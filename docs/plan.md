# Kế hoạch Triển khai End-to-End (Implementation Plan)

**Nguyên tắc tổ chức:** Triển khai theo mô hình **Contract-First & Parallel Tracks** — chốt hợp đồng API + `MockInferenceEngine` ngay từ tuần đầu để **đội Backend và đội AI/Model chạy song song**, không bị nghẽn chờ nhau, sau đó tích hợp lên **Jetson Orin Nano Super** và hoàn thiện **MLOps/CI-CD**.

---

## Giai đoạn 0: Chốt Hợp đồng Giao tiếp, Khung Repo & Dữ liệu (Tuần 1)
**Mục tiêu:** Cả AI và Backend đều có thể bắt tay vào code độc lập ngay sau tuần 1.

### Việc chung & Backend Track (Tuần 1)
1. **Scaffold cấu trúc thư mục repo & Shared Core (`src/core/`, `src/pipeline/`):**
   - Định nghĩa Pydantic schemas dùng chung (`ClassificationResult`, `DiseasePrediction`, `ReportResult`, `ReportStreamChunk`, `ApiError`).
   - Định nghĩa `BaseInferenceEngine` và cài đặt **`MockInferenceEngine`** (trả giả lập xác suất bệnh, ảnh heatmap PNG mẫu và stream token `Findings`/`Impression` có độ trễ mô phỏng).
   - Cài đặt bộ test khung `pytest` + linter (`ruff`) + `Dockerfile.pc` để test API ngay trên PC/Windows/Linux.

### AI / Model Track (Tuần 1)
2. **Thiết lập môi trường Train trên PC GPU & Kiểm tra Jetson:**
   - PC: PyTorch + CUDA, `timm`, `torchxrayvision`, `transformers`, `peft`, `pytorch-grad-cam`, `onnxruntime-gpu`, `mlflow`.
   - Jetson Orin Nano Super: kiểm tra bản JetPack/L4T, CUDA, TensorRT, RAM trống ở chế độ desktop vs headless, cài `jtop`.
3. **Chuẩn bị & Chia tập `IU X-Ray`:**
   - Parse báo cáo gốc -> trích `Findings`, `Impression`, `image_id`, `patient_id`/`study_id`, góc chụp (`PA/AP`).
   - Gán nhãn đa nhãn chuẩn hóa (`CheXbert` / rule-based `NegBio/CheXpert labeler`).
   - Chia cố định `train.csv` / `val.csv` / `test.csv` theo `patient_id` (70/15/15) + viết unit test kiểm tra **0% rò rỉ bệnh nhân**.

**Gate 0:** `MockInferenceEngine` chạy qua được unit test schema; `IU X-Ray` split sạch và sẵn sàng train.

---

## Giai đoạn 1: Song song — AI Nhánh 1 (Classification + XAI) & Backend Core API (Tuần 2)

### AI Track (Tuần 2)
1. **Train & Benchmark 4 model trên PC (`CLO1`):**
   - `DenseNet121` (`TorchXRayVision` + `ImageNet` pretrained), `ResNet50`, `EfficientNet-B4` (`224x224` chuẩn + 1 run `380x380`), `ViT`.
   - Log thí nghiệm, `Macro/Per-class AUC-ROC`, `Macro F1`, tối ưu ngưỡng `thresholds.json` trên tập Val.
2. **Triển khai Explainable AI & Export Bundle Nhánh 1:**
   - Cài đặt `Grad-CAM` (CNN), `Attention Rollout` / token-reshape `Grad-CAM` (`ViT`), và **gradient-free CAM** (`ResNet50`/`DenseNet121`).
   - Export model tốt nhất ra `artifacts/serving/classifier/` (`model.onnx`, `labels.json`, `thresholds.json`, `preprocess.json`).

### Backend Track (Tuần 2)
1. **Xây dựng `FastAPI` Core (`src/backend/`):**
   - Implement `GET /health`, `GET /ready`, `GET /api/v1/models`.
   - Implement `POST /api/v1/diagnose` và `POST /api/v1/diagnose/stream` (`SSE` streaming).
   - Implement **Image Validator** (MIME, magic bytes, giới hạn dung lượng, chuẩn hóa RGB/size).
   - Implement **Single-Worker Concurrency Guard** (`workers=1`, `asyncio.Semaphore(1)`, bounded queue trả `429`/`503` khi đầy, timeout guard).
2. **Viết Automated API Contract Tests (`tests/`):**
   - Test toàn bộ endpoint, mã lỗi (`INVALID_IMAGE_FORMAT`, `QUEUE_FULL`, `INFERENCE_TIMEOUT`), và format SSE stream bằng `MockInferenceEngine`.
   - Cuối tuần 2: Cắm **`ClassifierEngine` thật** (từ bundle Nhánh 1) thay cho phần mock classification và verify E2E trên PC.

**Gate 1:** Backend chạy ổn định API thật cho Nhánh 1 (trả xác suất bệnh + ảnh Grad-CAM dưới `0.5s`); có bảng benchmark 4 model trên tập Test.

---

## Giai đoạn 2: Song song — AI Nhánh 2 (VLM LoRA) & Backend Streaming + Frontend MVP (Tuần 3–4)

### AI Track (Tuần 3–4)
1. **Zero-shot Baseline & Chuẩn bị Prompt Tuning:**
   - Chạy baseline `InternVL2.5-1B/2B` và `Qwen2.5-VL-3B` trên tập Val/Test để lấy mốc so sánh.
   - Chuẩn bị tập Instruction Tuning `(Ảnh X-quang [+ Gợi ý nhãn Nhánh 1]) -> (Findings + Impression)` có cân bằng giữa ca bình thường và ca bệnh lý.
2. **Fine-tune LoRA trên PC GPU & Đánh giá Lâm sàng:**
   - Fine-tune LoRA (`r=8/16`) cho `InternVL2.5-1B/2B` và `Qwen2.5-VL-3B`.
   - Đánh giá trên tập Test: `BLEU-1..4`, `ROUGE-L`, `METEOR` **+ `CheXbert F1` (Clinical Efficacy)**.
   - Merge LoRA weights và hoàn thiện `artifacts/serving/vlm/` (kèm `prompt_template.txt`, `generation_config.json`).

### Backend & Frontend Track (Tuần 3–4)
1. **Hoàn thiện Backend Full Pipeline (`RealInferenceEngine`):**
   - Tích hợp cơ chế stream token bất đồng bộ (chạy inference trong executor thread + đẩy token qua `asyncio.Queue` ra SSE mà không block event loop của `FastAPI`).
   - Implement parser tách chắc chắn 2 trường `findings` và `impression` từ output VLM (có fallback xử lý nếu model sinh thiếu dấu phân cách).
   - Bổ sung structured logging (`request_id`, `stage1_latency_ms`, `ttft_ms`, `total_latency_ms`, `ram_used_mb`) và cơ chế `SAVE_INFERENCE_ARTIFACTS=false` mặc định.
2. **Xây dựng Frontend MVP (`frontend/`):**
   - Giao diện upload X-quang -> nhận SSE hiển thị ngay bảng xác suất + overlay Grad-CAM có thanh kéo opacity -> stream trực tiếp `Findings` & `Impression` + nút xuất báo cáo.

**Gate 2:** Toàn bộ hệ thống End-to-End (Frontend -> FastAPI SSE -> Classifier + VLM LoRA) chạy hoàn chỉnh trên PC; VLM fine-tune vượt rõ rệt bản zero-shot ở cả `ROUGE-L` và `CheXbert F1`.

---

## Giai đoạn 3: Tối ưu Edge & Triển khai End-to-End trên Jetson Orin Nano Super (Tuần 5–6)
**Mục tiêu:** Đưa toàn bộ Backend + 2 nhánh Model lên chạy thật trên Jetson trong ngưỡng 8GB RAM.

1. **Tối ưu & Lượng tử hóa Model cho Jetson (`src/edge/`):**
   - Nhánh 1: Đưa classifier về ONNX Runtime GPU (FP16) hoặc TensorRT + gradient-free CAM ($\le 350\text{ MB}$ RAM).
   - Nhánh 2: Lượng tử hóa VLM đã merge LoRA xuống **4-bit** (`AWQ` / `MLC-LLM` / `llama.cpp` mmproj / `TensorRT-LLM` tùy runtime ổn định nhất trên bản JetPack của bạn).
   - Đo lại `AUC-ROC`, `ROUGE-L`, `CheXbert F1` sau lượng tử hóa để chắc chắn độ sụt giảm nằm trong ngưỡng chấp nhận được.
2. **Đóng gói Backend ARM64 L4T Docker (`docker/Dockerfile.jetson`):**
   - Build image ARM64 dựa trên `nvcr.io/nvidia/l4t-jetpack` / `dustynv/l4t-pytorch`, cấu hình `uvicorn --workers 1`, mount/copy `artifacts/serving/`.
   - Chạy thử ở chế độ headless trên Jetson để tối ưu RAM trống.
3. **End-to-End Stress Test & Benchmark trên Jetson:**
   - Dùng script bắn tuần tự và bắn đồng thời (`concurrency=1, 2, 4`) vào `POST /api/v1/diagnose/stream` để kiểm chứng:
     - Request thứ 1 chạy mượt, request dư thừa bị queue/chặn đúng mã `429`/`503`, **không bị OOM crash**.
     - Đo đầy đủ trên `15W` và `25W`: HTTP E2E latency, Stage 1 latency, VLM `TTFT`, `tokens/s`, Peak RAM (`< 5.5 GB`), nhiệt độ (`jtop`).

**Gate 3:** Container Backend + AI chạy E2E ổn định trên Jetson Orin Nano Super với Peak RAM $< 5.5\text{ GB}$, có bảng benchmark hoàn chỉnh PC vs Jetson.

---

## Giai đoạn 4: MLOps & CI/CD Tự động hóa Toàn trình (Tuần 7–8)
**Mục tiêu:** Hoàn thiện quy trình vận hành & tự động hóa (`CLO2`).

1. **Đồng bộ Model Registry (`MLflow`):**
   - Chuẩn hóa script đóng gói `artifacts/serving/` từ run tốt nhất trên `MLflow` Model Registry (`production-jetson`).
2. **Thiết lập `GitHub Actions` (`.github/workflows/`):**
   - **CI Workflow:** Chạy mỗi lần PR/Push -> `ruff` + `pytest` (API contract & pipeline tests với `MockInferenceEngine`).
   - **CD Workflow:** Khi tag release mới -> build `Dockerfile.jetson` (ARM64) -> push lên GHCR / Docker Hub -> tự động deploy xuống Jetson (qua GitHub Self-Hosted Runner trên Jetson hoặc `Watchtower`) và chạy smoke test `/ready` + `/api/v1/diagnose`.

---

## Điểm Bắt đầu Ngay Bây giờ
Để khởi động **Giai đoạn 0** cho cả 2 team (AI + Backend), bước làm tiếp theo ngay trong repo này là:
1. Kiểm tra cấu hình Python/GPU trên PC hiện tại và phiên bản JetPack trên Jetson.
2. Scaffold cấu trúc thư mục (`configs/`, `src/core/`, `src/pipeline/`, `src/backend/`, `tests/`) kèm Pydantic schema + `MockInferenceEngine` + `FastAPI` skeleton để đội Backend làm việc ngay.
3. Tạo pipeline tải và chia tập `IU X-Ray` theo `patient_id` để đội AI chạy baseline.
