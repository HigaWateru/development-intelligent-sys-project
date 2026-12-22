# Model Serving Bundle (`artifacts/serving/`)

Đặt model đã export từ **MLflow** vào đúng cấu trúc sau để Backend tự nạp khi đặt `ENGINE_MODE=real`:

```text
artifacts/serving/
├── manifest.json                  # bundle_version, classifier/vlm metadata, SHA-256 checksums
├── classifier/
│   ├── model.onnx                 # Dual-output: (logits, last_conv_feature_map / attention / tokens)
│   ├── cam_weights.npy            # (CNN) Trọng số tuyến tính (num_classes, C) cho gradient-free CAM
│   ├── labels.json                # ["Atelectasis", "Cardiomegaly", ...] đúng thứ tự logits
│   ├── thresholds.json            # {"Atelectasis": 0.42, ...} tối ưu trên tập Val
│   └── preprocess.json            # Cấu hình tiền xử lý (hỗ trợ cả imagenet & torchxrayvision)
└── vlm/                           # Tùy chọn khi ENABLE_VLM=true
    ├── model_4bit/                # Weights đã merge LoRA + quantize 4-bit (phục vụ bởi sidecar)
    ├── generation_config.json     # {"max_new_tokens": 256, "temperature": 0.2}
    └── prompt_template.txt        # Template có biến {classifier_hints}
```

## 1. Ví dụ `manifest.json`
```json
{
  "bundle_version": "v1.0.0",
  "classifier": {
    "architecture": "densenet121",
    "runtime": "onnxruntime-fp16",
    "xai_method": "auto"
  },
  "vlm": {
    "model_name": "InternVL2.5-1B-LoRA-4bit",
    "runtime": "openai-compatible"
  },
  "checksums": {
    "classifier/model.onnx": "sha256:<hex_digest>"
  }
}
```
Giá trị `xai_method` hợp lệ: `"auto"`, `"cam"` (CNN), `"attention_rollout"` (ViT), `"token_norm"` (ViT), `"none"`.

## 2. Ví dụ `classifier/preprocess.json`
- **ImageNet pretrained (`ResNet50`, `EfficientNet-B4`, `ViT`, `DenseNet121`):**
  ```json
  {
    "input_size": [224, 224],
    "color_space": "RGB",
    "normalize_mode": "imagenet",
    "mean": [0.485, 0.456, 0.406],
    "std": [0.229, 0.224, 0.225]
  }
  ```
- **TorchXRayVision pretrained (`DenseNet121` grayscale `[-1024, 1024]`):**
  ```json
  {
    "input_size": [224, 224],
    "color_space": "L",
    "normalize_mode": "torchxrayvision"
  }
  ```

## 3. Shape output ONNX dual-output được hỗ trợ
| Kiến trúc | `outputs[0]` | `outputs[1]` (XAI) | Phương pháp XAI Backend tự chọn |
| :--- | :--- | :--- | :--- |
| `DenseNet121`, `ResNet50`, `EfficientNet-B4` | `(1, num_classes)` logits | `(1, C, H, W)` conv feature map | `compute_gradient_free_cam` (cần `cam_weights.npy`) |
| `ViT` (attention) | `(1, num_classes)` logits | `(1, H, N, N)` hoặc `(1, L, H, N, N)` | `compute_vit_attention_rollout` |
| `ViT` (patch tokens) | `(1, num_classes)` logits | `(1, N, D)` sau LayerNorm cuối | `compute_vit_token_cam` |

## 4. Tích hợp VLM (`ENABLE_VLM=true`)
Khởi chạy VLM sidecar tương thích OpenAI API (`mlc_llm serve`, `llama-server`, `vllm serve`, hoặc `ollama`), sau đó cấu hình trong `.env`:
```env
ENGINE_MODE=real
ENABLE_VLM=true
VLM_API_URL=http://localhost:8081/v1
VLM_MODEL_NAME=InternVL2.5-1B-LoRA-4bit
```

## 5. Kiểm tra hợp lệ bundle trước khi deploy
```powershell
.venv\Scripts\python.exe -m backend.pipeline.bundle --validate ./artifacts/serving --catalog ./configs/moh_catalog.yaml
```
Các file trọng số nặng đã được `.gitignore` tự động bỏ qua.
