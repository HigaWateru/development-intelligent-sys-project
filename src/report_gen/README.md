# Radiology Report Generation (`src/report_gen/`)

Khu vực dành cho đội AI triển khai Nhánh 2 (`ENABLE_VLM=true`):
- Fine-tune LoRA cho `InternVL2.5-1B/2B` hoặc `Qwen2.5-VL-3B`.
- Xuất `findings` & `impression`, đánh giá `BLEU-1..4`, `ROUGE-L`, `METEOR`, và `CheXbert F1`.
- Merge LoRA weights và đóng gói vào `artifacts/serving/vlm/`.
