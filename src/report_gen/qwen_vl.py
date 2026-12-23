"""Qwen2.5-VL-3B loader, QLoRA fine-tuning, zero-shot evaluation, and bundle export."""

from __future__ import annotations

import json
import os
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import torch
from peft import LoraConfig, PeftModel, get_peft_model, prepare_model_for_kbit_training
from PIL import Image
from qwen_vl_utils import process_vision_info
from torch.utils.data import DataLoader
from transformers import AutoProcessor, BitsAndBytesConfig, Qwen2_5_VLForConditionalGeneration

from src.report_gen.metrics import compute_report_metrics
from src.report_gen.prepare_vlm_dataset import IUxRayVlmDataset
from src.report_gen.prompts import DEFAULT_SYSTEM_PROMPT, build_user_prompt

os.environ.setdefault("MLFLOW_DISABLE_AGENT_HINT", "1")
os.environ.setdefault("MLFLOW_ALLOW_FILE_STORE", "true")
import mlflow  # noqa: E402

DEFAULT_VLM_MODEL_ID = "Qwen/Qwen2.5-VL-3B-Instruct"


@dataclass(frozen=True)
class VlmTrainConfig:
    model_id: str = DEFAULT_VLM_MODEL_ID
    data_dir: Path = Path("data/processed")
    checkpoint_dir: Path = Path("artifacts/checkpoints/qwen2_5_vl_3b_lora")
    serving_dir: Path = Path("artifacts/serving")
    mlflow_tracking_uri: str = "sqlite:///artifacts/mlflow.db"
    experiment_name: str = "cxr-moh-branch2-vlm"
    epochs: int = 1
    batch_size: int = 1
    grad_accum_steps: int = 8
    lr: float = 1e-4
    lora_r: int = 8
    lora_alpha: int = 16
    lora_dropout: float = 0.05
    max_new_tokens: int = 256
    guided_prob: float = 0.7
    use_4bit: bool = True
    seed: int = 42
    min_pixels: int = 128 * 28 * 28
    max_pixels: int = 256 * 28 * 28
    eval_max_samples: int | None = None
    train_max_steps: int | None = None


def build_qwen_messages(
    image: Image.Image,
    user_prompt: str,
    *,
    system_prompt: str = DEFAULT_SYSTEM_PROMPT,
    assistant_text: str | None = None,
) -> list[dict[str, Any]]:
    """Build Qwen2.5-VL chat conversation messages for training or inference."""
    messages: list[dict[str, Any]] = [
        {"role": "system", "content": system_prompt},
        {
            "role": "user",
            "content": [
                {"type": "image", "image": image},
                {"type": "text", "text": user_prompt},
            ],
        },
    ]
    if assistant_text is not None:
        messages.append({"role": "assistant", "content": assistant_text})
    return messages


def load_qwen_vl_model(
    model_id_or_path: str | Path = DEFAULT_VLM_MODEL_ID,
    *,
    use_4bit: bool = True,
    min_pixels: int = 128 * 28 * 28,
    max_pixels: int = 256 * 28 * 28,
    adapter_path: Path | None = None,
    for_training: bool = False,
) -> tuple[Any, Any]:
    """Load Qwen2.5-VL model and AutoProcessor (optionally with 4-bit QLoRA / PEFT adapter)."""
    has_cuda = torch.cuda.is_available()
    compute_dtype = (
        torch.bfloat16
        if (has_cuda and torch.cuda.is_bf16_supported())
        else (torch.float16 if has_cuda else torch.float32)
    )

    quant_config = None
    if use_4bit and has_cuda:
        quant_config = BitsAndBytesConfig(
            load_in_4bit=True,
            bnb_4bit_quant_type="nf4",
            bnb_4bit_use_double_quant=True,
            bnb_4bit_compute_dtype=compute_dtype,
        )

    processor = AutoProcessor.from_pretrained(
        str(model_id_or_path),
        min_pixels=min_pixels,
        max_pixels=max_pixels,
    )
    model_kwargs: dict[str, Any] = {
        "torch_dtype": compute_dtype,
        "device_map": "auto" if has_cuda else None,
        "use_kernels": False,
    }
    if has_cuda:
        model_kwargs["attn_implementation"] = "sdpa"
    if quant_config is not None:
        model_kwargs["quantization_config"] = quant_config

    model = Qwen2_5_VLForConditionalGeneration.from_pretrained(
        str(model_id_or_path),
        **model_kwargs,
    )

    if for_training and quant_config is not None:
        model = prepare_model_for_kbit_training(model)

    if adapter_path is not None:
        model = PeftModel.from_pretrained(model, str(adapter_path), is_trainable=for_training)

    return model, processor


class QwenVlmCollator:
    """Batch collator masking system + prompt + image tokens with ``-100`` in labels."""

    def __init__(self, processor: Any) -> None:
        self.processor = processor

    def __call__(self, batch: list[dict[str, Any]]) -> dict[str, torch.Tensor]:
        self.processor.tokenizer.padding_side = "right"
        full_texts: list[str] = []
        prompt_texts: list[str] = []
        images_batch: list[Any] = []

        for item in batch:
            prompt_msgs = build_qwen_messages(
                item["image"],
                item["user_prompt"],
                system_prompt=item["system_prompt"],
            )
            full_msgs = build_qwen_messages(
                item["image"],
                item["user_prompt"],
                system_prompt=item["system_prompt"],
                assistant_text=item["target_text"],
            )
            prompt_texts.append(
                self.processor.apply_chat_template(
                    prompt_msgs, tokenize=False, add_generation_prompt=True
                )
            )
            full_texts.append(
                self.processor.apply_chat_template(
                    full_msgs, tokenize=False, add_generation_prompt=False
                )
            )
            img_inputs, _ = process_vision_info(full_msgs)
            if img_inputs:
                images_batch.extend(img_inputs)

        model_inputs = self.processor(
            text=full_texts,
            images=images_batch if images_batch else None,
            padding=True,
            return_tensors="pt",
        )
        labels = model_inputs["input_ids"].clone()
        pad_id = self.processor.tokenizer.pad_token_id
        if pad_id is not None:
            labels[labels == pad_id] = -100

        # Mask each example's prompt prefix (including expanded image vision tokens).
        for idx, (prompt_txt, item) in enumerate(zip(prompt_texts, batch, strict=True)):
            prompt_msgs = build_qwen_messages(
                item["image"],
                item["user_prompt"],
                system_prompt=item["system_prompt"],
            )
            item_imgs, _ = process_vision_info(prompt_msgs)
            prompt_inputs = self.processor(
                text=[prompt_txt],
                images=item_imgs if item_imgs else None,
                padding=False,
                return_tensors="pt",
            )
            prompt_len = int(prompt_inputs["input_ids"].shape[1])
            labels[idx, :prompt_len] = -100

        model_inputs["labels"] = labels
        return dict(model_inputs)


@torch.no_grad()
def generate_report_text(
    model: Any,
    processor: Any,
    image: Image.Image,
    *,
    user_prompt: str,
    system_prompt: str = DEFAULT_SYSTEM_PROMPT,
    max_new_tokens: int = 256,
) -> str:
    """Run deterministic greedy generation for one chest X-ray image."""
    model.eval()
    processor.tokenizer.padding_side = "left"
    messages = build_qwen_messages(image, user_prompt, system_prompt=system_prompt)
    prompt_text = processor.apply_chat_template(
        messages, tokenize=False, add_generation_prompt=True
    )
    img_inputs, _ = process_vision_info(messages)
    inputs = processor(
        text=[prompt_text],
        images=img_inputs if img_inputs else None,
        padding=True,
        return_tensors="pt",
    )
    target_device = next(model.parameters()).device
    inputs = {
        k: v.to(target_device) if isinstance(v, torch.Tensor) else v for k, v in inputs.items()
    }
    output_ids = model.generate(
        **inputs,
        max_new_tokens=max_new_tokens,
        do_sample=False,
    )
    prompt_len = int(inputs["input_ids"].shape[1])
    generated_ids = output_ids[:, prompt_len:]
    decoded = processor.batch_decode(generated_ids, skip_special_tokens=True)
    return decoded[0].strip() if decoded else ""


def evaluate_qwen_vlm(
    model: Any,
    processor: Any,
    jsonl_path: Path,
    *,
    guided: bool = True,
    max_new_tokens: int = 256,
    max_samples: int | None = None,
) -> dict[str, Any]:
    """Evaluate zero-shot or fine-tuned Qwen2.5-VL on ``vlm_{val,test}.jsonl``."""
    dataset = IUxRayVlmDataset(jsonl_path, guided_prob=(1.0 if guided else 0.0))
    limit = len(dataset) if max_samples is None else min(len(dataset), max_samples)

    predictions: list[str] = []
    references: list[str] = []
    ref_labels: list[list[str]] = []

    t0 = time.perf_counter()
    for idx in range(limit):
        item = dataset[idx]
        prompt = build_user_prompt(item["positive_labels"], guided=guided)
        pred_text = generate_report_text(
            model,
            processor,
            item["image"],
            user_prompt=prompt,
            system_prompt=item["system_prompt"],
            max_new_tokens=max_new_tokens,
        )
        predictions.append(pred_text)
        references.append(item["target_text"])
        ref_labels.append(item["positive_labels"])
        if (idx + 1) % 25 == 0 or (idx + 1) == limit:
            print(f"[VLM Eval] {idx + 1}/{limit} samples completed", flush=True)

    metrics = compute_report_metrics(predictions, references, reference_labels=ref_labels)
    metrics["elapsed_s"] = round(time.perf_counter() - t0, 2)
    metrics["guided"] = guided
    return metrics


def export_qwen_vlm_bundle(
    *,
    base_model_id: str = DEFAULT_VLM_MODEL_ID,
    adapter_dir: Path,
    output_dir: Path = Path("artifacts/serving"),
    max_new_tokens: int = 256,
    metrics: dict[str, Any] | None = None,
) -> Path:
    """Merge LoRA adapter into Qwen2.5-VL base weights and save to ``artifacts/serving/vlm/``."""
    vlm_dir = Path(output_dir) / "vlm"
    model_dir = vlm_dir / "model_4bit"
    model_dir.mkdir(parents=True, exist_ok=True)

    # Merge in bf16/fp16 (PEFT merge_and_unload requires non-quantized base weights).
    base_model, processor = load_qwen_vl_model(
        base_model_id,
        use_4bit=False,
        adapter_path=adapter_dir,
        for_training=False,
    )
    merged_model = base_model.merge_and_unload()
    merged_model.save_pretrained(str(model_dir), safe_serialization=True)
    processor.save_pretrained(str(model_dir))

    gen_cfg = {
        "max_new_tokens": max_new_tokens,
        "do_sample": False,
        "temperature": 0.0,
    }
    (vlm_dir / "generation_config.json").write_text(
        json.dumps(gen_cfg, indent=2), encoding="utf-8"
    )
    (vlm_dir / "prompt_template.txt").write_text(
        (
            "Preliminary classifier hints: {classifier_hints}.\n"
            "Using the chest X-ray image as primary evidence and these hints as reference, "
            "write the `Findings:` and `Impression:` sections."
        ),
        encoding="utf-8",
    )

    manifest_path = Path(output_dir) / "manifest.json"
    manifest: dict[str, Any] = {}
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    manifest.setdefault("bundle_version", "v1.0.0")
    manifest["vlm"] = {
        "model_name": "Qwen2.5-VL-3B-Instruct-LoRA",
        "base_model_id": base_model_id,
        "runtime": "transformers",
        "metrics": metrics or {},
    }
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")
    return model_dir


def train_qwen_lora(cfg: VlmTrainConfig) -> dict[str, Any]:
    """Fine-tune Qwen2.5-VL-3B-Instruct with QLoRA on IU X-Ray and log to MLflow."""
    torch.manual_seed(cfg.seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(cfg.seed)

    if cfg.mlflow_tracking_uri.startswith("sqlite:///"):
        db_part = cfg.mlflow_tracking_uri[len("sqlite:///") :]
        Path(db_part).parent.mkdir(parents=True, exist_ok=True)

    mlflow.set_tracking_uri(cfg.mlflow_tracking_uri)
    mlflow.set_experiment(cfg.experiment_name)

    model, processor = load_qwen_vl_model(
        cfg.model_id,
        use_4bit=cfg.use_4bit,
        min_pixels=cfg.min_pixels,
        max_pixels=cfg.max_pixels,
        for_training=True,
    )
    lora_cfg = LoraConfig(
        r=cfg.lora_r,
        lora_alpha=cfg.lora_alpha,
        lora_dropout=cfg.lora_dropout,
        bias="none",
        task_type="CAUSAL_LM",
        target_modules=[
            "q_proj",
            "k_proj",
            "v_proj",
            "o_proj",
            "gate_proj",
            "up_proj",
            "down_proj",
        ],
    )
    model = get_peft_model(model, lora_cfg)
    model.config.use_cache = False

    train_ds = IUxRayVlmDataset(
        cfg.data_dir / "vlm_train.jsonl",
        guided_prob=cfg.guided_prob,
        seed=cfg.seed,
    )
    loader = DataLoader(
        train_ds,
        batch_size=cfg.batch_size,
        shuffle=True,
        collate_fn=QwenVlmCollator(processor),
    )

    optimizer = torch.optim.AdamW(
        (p for p in model.parameters() if p.requires_grad),
        lr=cfg.lr,
        weight_decay=0.01,
    )
    total_opt_steps = max(
        1,
        (len(loader) * cfg.epochs) // max(1, cfg.grad_accum_steps),
    )
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=total_opt_steps)

    cfg.checkpoint_dir.mkdir(parents=True, exist_ok=True)
    global_step = 0
    t_start = time.perf_counter()

    with mlflow.start_run(run_name="qwen2_5_vl_3b-lora"):
        mlflow.log_params(
            {
                "model_id": cfg.model_id,
                "epochs": cfg.epochs,
                "batch_size": cfg.batch_size,
                "grad_accum_steps": cfg.grad_accum_steps,
                "lr": cfg.lr,
                "lora_r": cfg.lora_r,
                "lora_alpha": cfg.lora_alpha,
                "use_4bit": cfg.use_4bit,
                "guided_prob": cfg.guided_prob,
                "train_samples": len(train_ds),
            }
        )

        for epoch in range(1, cfg.epochs + 1):
            model.train()
            optimizer.zero_grad(set_to_none=True)
            running_loss = 0.0
            steps_in_epoch = 0
            device = next(model.parameters()).device

            for step, batch in enumerate(loader, start=1):
                batch_dev = {
                    k: v.to(device) if isinstance(v, torch.Tensor) else v for k, v in batch.items()
                }
                outputs = model(**batch_dev)
                loss = outputs.loss / max(1, cfg.grad_accum_steps)
                loss.backward()
                running_loss += float(outputs.loss.item())
                steps_in_epoch += 1

                if step % cfg.grad_accum_steps == 0 or step == len(loader):
                    torch.nn.utils.clip_grad_norm_(model.parameters(), max_norm=1.0)
                    optimizer.step()
                    scheduler.step()
                    optimizer.zero_grad(set_to_none=True)
                    global_step += 1

                    if global_step % 10 == 0:
                        avg_loss = running_loss / max(1, steps_in_epoch)
                        mlflow.log_metric("train_loss", avg_loss, step=global_step)
                        print(
                            f"[VLM Train] epoch={epoch}/{cfg.epochs} step={global_step} "
                            f"loss={avg_loss:.4f}",
                            flush=True,
                        )

                    if global_step % 50 == 0 and torch.cuda.is_available():
                        torch.cuda.empty_cache()

                    if cfg.train_max_steps is not None and global_step >= cfg.train_max_steps:
                        break

            epoch_loss = running_loss / max(1, steps_in_epoch)
            mlflow.log_metric("epoch_train_loss", epoch_loss, step=epoch)
            if cfg.train_max_steps is not None and global_step >= cfg.train_max_steps:
                break

        model.save_pretrained(str(cfg.checkpoint_dir))
        processor.save_pretrained(str(cfg.checkpoint_dir))
        if torch.cuda.is_available():
            torch.cuda.empty_cache()

        model.config.use_cache = True
        test_metrics = evaluate_qwen_vlm(
            model,
            processor,
            cfg.data_dir / "vlm_test.jsonl",
            guided=True,
            max_new_tokens=cfg.max_new_tokens,
            max_samples=cfg.eval_max_samples,
        )
        mlflow.log_metrics(
            {
                "test_bleu_1": test_metrics["bleu_1"],
                "test_bleu_4": test_metrics["bleu_4"],
                "test_rouge_l": test_metrics["rouge_l"],
                "test_meteor": test_metrics["meteor"],
                "test_clinical_macro_f1": test_metrics["clinical_macro_f1"],
                "test_clinical_micro_f1": test_metrics["clinical_micro_f1"],
            }
        )
        mlflow.log_dict(test_metrics, "vlm_test_metrics.json")

    return {
        "model_id": cfg.model_id,
        "adapter_dir": cfg.checkpoint_dir.as_posix(),
        "elapsed_s": round(time.perf_counter() - t_start, 2),
        "test_metrics": test_metrics,
    }
