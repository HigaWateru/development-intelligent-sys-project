# Edge Optimization (`src/edge/`)

Khu vực dành cho script tối ưu & benchmark trên Jetson Orin Nano Super (8GB RAM):
- Export ONNX FP16 / TensorRT cho Nhánh 1 ($\le 350\text{ MB}$ RAM).
- Quantize 4-bit (AWQ / MLC-LLM / llama.cpp) cho Nhánh 2.
- Script bắn tải đo `TTFT`, `tokens/s`, Peak RAM (`< 5.5 GB`), chế độ `15W` vs `25W`.
