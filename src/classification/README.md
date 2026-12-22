# Classification & XAI Module (`src/classification/`)

Khu vực dành cho đội AI triển khai Nhánh 1 (CLO1):
- Dataset loader `IU X-Ray` (chia theo `patient_id`, 0% leak).
- Fine-tune & benchmark 4 kiến trúc: `DenseNet121`, `ResNet50`, `EfficientNet-B4`, `ViT`.
- Explainable AI: `Grad-CAM` (offline PC eval) và export **dual-output ONNX** + `cam_weights.npy` / `Attention Rollout` vào `artifacts/serving/classifier/`.
