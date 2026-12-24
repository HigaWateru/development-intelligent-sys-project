"""CLI entrypoint for Qwen2.5-VL-3B zero-shot baseline, LoRA fine-tuning, and export."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

from ai.report_gen.qwen_vl import (
    DEFAULT_VLM_MODEL_ID,
    VlmTrainConfig,
    evaluate_qwen_vlm,
    export_qwen_vlm_bundle,
    load_qwen_vl_model,
    train_qwen_lora,
)


def main() -> None:
    parser = argparse.ArgumentParser(description="Branch 2: Qwen2.5-VL-3B baseline, LoRA & export.")
    parser.add_argument("--model-id", type=str, default=DEFAULT_VLM_MODEL_ID)
    parser.add_argument("--data-dir", type=Path, default=Path("data/processed"))
    parser.add_argument(
        "--checkpoint-dir",
        type=Path,
        default=Path("artifacts/checkpoints/qwen2_5_vl_3b_lora"),
    )
    parser.add_argument("--serving-dir", type=Path, default=Path("artifacts/serving"))
    parser.add_argument("--eval-baseline", action="store_true", help="Run zero-shot baseline.")
    parser.add_argument("--train", action="store_true", help="Run QLoRA fine-tuning.")
    parser.add_argument("--export", action="store_true", help="Merge LoRA & export serving bundle.")
    parser.add_argument("--epochs", type=int, default=1)
    parser.add_argument("--batch-size", type=int, default=1)
    parser.add_argument("--grad-accum-steps", type=int, default=8)
    parser.add_argument("--lr", type=float, default=1e-4)
    parser.add_argument("--lora-r", type=int, default=8)
    parser.add_argument("--min-pixels", type=int, default=128 * 28 * 28)
    parser.add_argument("--max-pixels", type=int, default=384 * 28 * 28)
    parser.add_argument("--guided-prob", type=float, default=0.70)
    parser.add_argument("--eval-every-steps", type=int, default=50)
    parser.add_argument("--patience", type=int, default=3)
    parser.add_argument("--stop-loss", type=float, default=0.77)
    parser.add_argument("--no-vision-merger", action="store_true")
    parser.add_argument("--max-samples", type=int, default=None)
    parser.add_argument("--max-steps", type=int, default=None)
    parser.add_argument("--no-4bit", action="store_true")
    parser.add_argument(
        "--report-out",
        type=Path,
        default=Path("artifacts/benchmarks/vlm_qwen25_3b_report.json"),
    )
    args = parser.parse_args()

    summary: dict[str, Any] = {}
    if args.report_out.is_file():
        try:
            summary = json.loads(args.report_out.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            summary = {}
    summary["model_id"] = args.model_id

    if args.eval_baseline:
        model, processor = load_qwen_vl_model(
            args.model_id,
            use_4bit=not args.no_4bit,
            min_pixels=args.min_pixels,
            max_pixels=args.max_pixels,
            for_training=False,
        )
        summary["zero_shot_test"] = evaluate_qwen_vlm(
            model,
            processor,
            args.data_dir / "vlm_test.jsonl",
            guided=True,
            max_samples=args.max_samples,
        )
        del model
        import gc

        import torch

        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()

    if args.train:
        cfg = VlmTrainConfig(
            model_id=args.model_id,
            data_dir=args.data_dir,
            checkpoint_dir=args.checkpoint_dir,
            serving_dir=args.serving_dir,
            epochs=args.epochs,
            batch_size=args.batch_size,
            grad_accum_steps=args.grad_accum_steps,
            lr=args.lr,
            lora_r=args.lora_r,
            lora_alpha=args.lora_r * 2,
            guided_prob=args.guided_prob,
            eval_every_steps=args.eval_every_steps,
            early_stopping_patience=args.patience,
            stop_train_loss=(args.stop_loss if args.stop_loss > 0 else None),
            use_4bit=not args.no_4bit,
            include_vision_merger=not args.no_vision_merger,
            min_pixels=args.min_pixels,
            max_pixels=args.max_pixels,
            eval_max_samples=args.max_samples,
            train_max_steps=args.max_steps,
        )
        summary["lora_train"] = train_qwen_lora(cfg)
        import gc

        import torch

        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()

    if args.export:
        metrics = summary.get("lora_train", {}).get("test_metrics", {})
        bundle_path = export_qwen_vlm_bundle(
            base_model_id=args.model_id,
            adapter_dir=args.checkpoint_dir,
            output_dir=args.serving_dir,
            metrics=metrics,
        )
        summary["exported_vlm_dir"] = bundle_path.as_posix()

    args.report_out.parent.mkdir(parents=True, exist_ok=True)
    args.report_out.write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(summary, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
