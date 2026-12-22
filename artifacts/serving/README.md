# Model Serving Bundle (`artifacts/serving/`)

Đặt model đã export từ **MLflow** vào đúng cấu trúc sau để Backend tự nạp khi đặt `ENGINE_MODE=real`:

```text
artifacts/serving/
├── manifest.json                  # bundle_version, classifier/vlm metadata, checksums
├── classifier/
│   ├── model.onnx                 # Dual-output: (logits, last_conv_feature_map / attention)
│   ├── cam_weights.npy            # Trọng số tuyến tính (num_classes, C) tính gradient-free CAM
│   ├── labels.json                # ["Atelectasis", "Cardiomegaly", ...] đúng thứ tự logits
│   ├── thresholds.json            # {"Atelectasis": 0.42, ...} tối ưu trên tập Val
│   └── preprocess.json            # {"input_size": [224, 224], "mean": [...], "std": [...], "color_space": "RGB"}
└── vlm/                           # Tùy chọn khi ENABLE_VLM=true
    ├── model_4bit/
    ├── generation_config.json
    └── prompt_template.txt
```

Các file trọng số nặng đã được `.gitignore` tự động bỏ qua.
