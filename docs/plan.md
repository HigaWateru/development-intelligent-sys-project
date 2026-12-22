# Kế hoạch Triển khai End-to-End (Implementation Plan)

**Nguyên tắc tổ chức:** Triển khai theo mô hình **Contract-First & Parallel Tracks** — chốt hợp đồng API, `MockInferenceEngine` và bộ schema chuẩn Bộ Y tế ngay từ tuần đầu để **đội Backend và đội AI/Model chạy song song**. Sản phẩm bàn giao chính được đảm bảo chạy mượt trên **PC/Server Docker (`x86_64`)** (kể cả khi `ENABLE_VLM=false`), sau đó mới mở rộng tối ưu lên **Jetson Orin Nano Super (`ARM64`)**.

---

## Giai đoạn 0: Chốt Hợp đồng Giao tiếp, Chuẩn Bộ Y tế & Dữ liệu (Tuần 1)
**Mục tiêu:** Cả AI và Backend đều có thể bắt tay vào code độc lập ngay sau tuần 1; chốt cứng định dạng DICOM, ICD-10, XML4 và FHIR R4.

### Việc chung & Backend Track (Tuần 1)
1. **Scaffold cấu trúc thư mục repo & Shared Core (`src/core/`, `src/pipeline/`, `configs/`):**
   - Định nghĩa Pydantic schemas dùng chung (`ClassificationResult`, `DiseasePrediction`, `ReportResult`, `ReportStreamChunk`, `DicomMetadata`, `MohReportRecord`, `ReviewRequest`, `ApiError`).
   - Định nghĩa `BaseInferenceEngine` (bổ sung `cancel_event: threading.Event | None = None` cho `stream_report`) và cài đặt **`MockInferenceEngine`**.
   - Tạo **`configs/moh_catalog.yaml`** (ánh xạ 14 nhãn CheXpert/IU X-Ray ↔ tên tiếng Việt ↔ mã ICD-10 BYT ↔ mã DVKT CĐHA mặc định).
   - Tạo **`configs/schemas/xml4_130_byt.xsd`** (schema kiểm tra định dạng XML4 theo Quyết định 130/QĐ-BYT).
   - Thiết kế **SQLite schema (`src/storage/`)** cho lưu trữ nhẹ (`reports`, `audit_logs` — không lưu ảnh X-quang gốc).
   - Cài đặt bộ test khung `pytest` + linter `ruff` + `docker/Dockerfile.pc` (`x86_64`).

### AI / Model Track (Tuần 1)
2. **Thiết lập môi trường Train trên PC GPU & Kiểm tra Jetson:**
   - PC: PyTorch + CUDA, `timm`, `torchxrayvision`, `transformers`, `peft`, `pytorch-grad-cam`, `onnxruntime-gpu`, `mlflow`.
   - Jetson Orin Nano Super (nếu sẵn thiết bị): kiểm tra bản JetPack/L4T, CUDA, TensorRT, RAM trống ở chế độ headless, cài `jtop`.
3. **Chuẩn bị & Chia tập `IU X-Ray`:**
   - Parse báo cáo gốc -> trích `Findings`, `Impression`, `image_id`, `patient_id`/`study_id`, góc chụp (`PA/AP`).
   - Gán nhãn đa nhãn chuẩn hóa (`CheXbert` / rule-based `NegBio/CheXpert labeler`).
   - Chia cố định `train.csv` / `val.csv` / `test.csv` theo `patient_id` (70/15/15) + viết unit test kiểm tra **0% rò rỉ bệnh nhân**.

**Gate 0:** `MockInferenceEngine` chạy qua unit test schema; `configs/moh_catalog.yaml` và `xml4_130_byt.xsd` sẵn sàng; helper validate XSD & `fhir.resources` hoạt động; `IU X-Ray` split sạch.

---

## Giai đoạn 1: Song song — AI Nhánh 1 (CLO1) & Backend Full MOH Standardization (Tuần 2)

### AI Track (Tuần 2)
1. **Train & Benchmark 4 model trên PC (`CLO1`):**
   - `DenseNet121` (`TorchXRayVision` + `ImageNet` pretrained), `ResNet50`, `EfficientNet-B4` (`224x224` chuẩn + 1 run `380x380`), `ViT`.
   - Log thí nghiệm lên `MLflow`: `Macro/Per-class AUC-ROC`, `Macro F1`, tối ưu ngưỡng `thresholds.json` trên tập Val.
2. **Triển khai Explainable AI & Export Bundle Nhánh 1:**
   - Offline eval: `Grad-CAM` cho cả 4 model để đưa vào báo cáo thử nghiệm.
   - Production export (`artifacts/serving/classifier/`): dual-output ONNX `(logits, last_conv_feature_map)` + `cam_weights.npy` cho CNN (**gradient-free CAM**), hoặc attention weights / token map cho `ViT` (**`Attention Rollout`**), kèm `labels.json`, `thresholds.json`, `preprocess.json`.

### Backend Track (Tuần 2)
1. **Xây dựng Tầng Chuẩn hoá Bộ Y tế (`src/standards/`):**
   - `dicom_handler.py`: Đọc `.dcm` (`pydicom`), xử lý `MONOCHROME1` → `MONOCHROME2`, `RescaleSlope`/`Intercept`, `WindowCenter`/`WindowWidth` (fallback percentile `1%–99%`), trích metadata, ẩn danh PHI (`DICOM PS3.15`).
   - `icd10_mapper.py`: Ánh xạ nhãn dự đoán sang tiếng Việt + mã ICD-10 + mã DVKT BYT từ `configs/moh_catalog.yaml`.
   - `vn_report_template.py`: Sinh bản nháp `MO_TA` / `KET_LUAN` tiếng Việt chuẩn từ nhãn dương tính (hoạt động ngay khi `ENABLE_VLM=false`).
   - `xml130_exporter.py`: Xuất `XML4` UTF-8 bọc `<![CDATA[...]]>` và validate bằng `configs/schemas/xml4_130_byt.xsd`.
   - `fhir_exporter.py`: Xuất `HL7 FHIR R4 Bundle` (`ImagingStudy`, `Observation`, `DiagnosticReport`) validate bằng `fhir.resources`.
2. **Xây dựng `FastAPI` Core & SQLite Storage (`src/backend/`, `src/storage/`):**
   - Endpoints hệ thống: `GET /health`, `GET /ready`, `GET /api/v1/models`, `GET /api/v1/catalog/icd10`.
   - Endpoints chẩn đoán: `POST /api/v1/diagnose` và `POST /api/v1/diagnose/stream` (SSE: `metadata` → `classification` → `report_token` → `report_complete`).
   - Endpoints nghiệp vụ y tế: `GET /api/v1/reports`, `GET /api/v1/reports/{report_id}`, `PATCH /api/v1/reports/{report_id}/review` (`preliminary` → `final`), `GET /api/v1/reports/{report_id}/export?format=xml130|fhir_json&allow_preliminary=false`.
   - Implement **Image/DICOM Validator** (MIME, magic bytes, giới hạn `25 MB` `.dcm` / `15 MB` `.png/.jpg`, resize heatmap tối đa `512x512`).
   - Implement **Single-Worker Concurrency Guard** (`workers=1`, `asyncio.Semaphore(1)`, bounded queue trả `429`/`503`, timeout guard, giữ `SAVE_INFERENCE_ARTIFACTS=false`).
3. **Viết Automated Contract & Standards Tests (`tests/`):**
   - Tạo file DICOM giả lập (bao gồm `MONOCHROME1`) trong `tests/fixtures/`.
   - Test toàn bộ endpoint, mã lỗi (`INVALID_IMAGE_FORMAT`, `INVALID_DICOM_FILE`, `QUEUE_FULL`, `REPORT_NOT_FINALIZED`, `INFERENCE_TIMEOUT`), validate **XML4** bằng XSD và validate **FHIR R4** bằng `fhir.resources` với `MockInferenceEngine`.
   - Cuối tuần 2: Cắm **`ClassifierEngine` thật** (từ bundle Nhánh 1) thay mock và verify E2E trên PC.

**Gate 1:** Đạt **demo End-to-End chuẩn Bộ Y tế hoàn chỉnh** ngay cả khi `ENABLE_VLM=false`: Upload DICOM/PNG → Classifier thật + Grad-CAM (`< 0.5s`) → Bản nháp tiếng Việt + ICD-10 → Bác sĩ duyệt `final` → Xuất `XML4` & `HL7 FHIR R4` hợp lệ; hoàn tất bảng benchmark 4 model trên tập Test.

---

## Giai đoạn 2: Song song — AI Nhánh 2 (VLM LoRA) & Backend Streaming + Frontend MVP (Tuần 3–4)

### AI Track (Tuần 3–4)
1. **Zero-shot Baseline & Chuẩn bị Prompt Tuning:**
   - Chạy baseline `InternVL2.5-1B/2B` và `Qwen2.5-VL-3B` trên tập Val/Test.
   - Chuẩn bị tập Instruction Tuning `(Ảnh X-quang [+ Gợi ý nhãn Nhánh 1]) -> (Findings + Impression)`.
2. **Fine-tune LoRA trên PC GPU & Đánh giá Lâm sàng:**
   - Fine-tune LoRA (`r=8/16`) cho `InternVL2.5-1B/2B` và `Qwen2.5-VL-3B`.
   - Đánh giá trên tập Test: `BLEU-1..4`, `ROUGE-L`, `METEOR` **+ `CheXbert F1` (Clinical Efficacy)**.
   - Merge LoRA weights và hoàn thiện `artifacts/serving/vlm/`.

### Backend & Frontend Track (Tuần 3–4)
1. **Hoàn thiện Backend Full Pipeline (`RealInferenceEngine`):**
   - Bật `ENABLE_VLM=true`, stream token bất đồng bộ (executor thread + `asyncio.Queue` ra SSE), hỗ trợ **hủy ngay khi client ngắt kết nối** (`request.is_disconnected()` + `cancel_event`).
   - Parser tách chắc chắn `findings_en` / `impression_en` + lớp chuẩn hoá/bản địa hoá sang `mo_ta_vi` / `ket_luan_vi` (tự động fallback về `vn_report_template.py` khi tắt VLM hoặc timeout).
   - Bổ sung structured logging (ẩn danh PHI, gồm `request_id`, `stage1_latency_ms`, `ttft_ms`, `total_latency_ms`, `ram_used_mb`).
2. **Xây dựng Frontend MVP (`frontend/` — `React` + `TypeScript` + `Vite`):**
   - Khởi tạo project `React 18+` + `TypeScript` (strict mode) + `Vite` + `Tailwind CSS`, typed API/SSE client đồng bộ schema OpenAPI từ FastAPI (`fetch` `ReadableStream` hoặc `@microsoft/fetch-event-source`).
   - Upload ảnh `.dcm` / `.png` / `.jpg` + nhập `MA_LK` / `MA_DICH_VU` → hiển thị xác suất + tên tiếng Việt + mã **ICD-10** + HTML5 `<canvas>` overlay Grad-CAM có thanh kéo opacity.
   - Khung stream trực tiếp `Findings` / `Impression` + **Panel Duyệt Bác sĩ** (chỉnh sửa `MO_TA` / `KET_LUAN`, chọn ICD-10, nhập `MA_BS_DOC_KQ`, nút chốt `final`).
   - Nút 1-click **Xuất XML4 (QĐ 130/QĐ-BYT)**, **Xuất HL7 FHIR R4 JSON** và xuất PDF/JSON.

**Gate 2:** Toàn bộ hệ thống End-to-End (Frontend → FastAPI SSE → DICOM → Classifier + VLM LoRA → Duyệt Bác sĩ → XML4 / FHIR R4) chạy hoàn chỉnh trên PC; VLM fine-tune vượt bản zero-shot ở `ROUGE-L` và `CheXbert F1`.

---

## Giai đoạn 3: Đóng gói Primary Docker (`x86_64`) & Tối ưu Edge trên Jetson (Tuần 5–6)
**Mục tiêu:** Đảm bảo bản bàn giao chính chạy ổn định bằng Docker trên PC/Server trước, sau đó triển khai và đo đạc trên Jetson Orin Nano Super trong ngưỡng 8GB RAM.

1. **Đóng gói & Verify Primary Deployment (`docker/Dockerfile.pc`, `docker-compose.yml`):**
   - Chạy đồng bộ Backend + Frontend (+ MLflow nếu cần) trên `x86_64`, kiểm thử cả hai chế độ `ENABLE_VLM=true` và `ENABLE_VLM=false`.
2. **Tối ưu & Lượng tử hóa Model cho Jetson (`src/edge/`):**
   - Nhánh 1: Classifier ONNX Runtime GPU (FP16) hoặc TensorRT + dual-output CAM ($\le 350\text{ MB}$ RAM).
   - Nhánh 2: Lượng tử hóa VLM đã merge LoRA xuống **4-bit** (`AWQ` / `MLC-LLM` / `llama.cpp` mmproj / `TensorRT-LLM` tùy bản JetPack).
   - Đo lại `AUC-ROC`, `ROUGE-L`, `CheXbert F1` sau lượng tử hóa.
3. **Đóng gói Edge Docker (`docker/Dockerfile.jetson`) & Stress Test:**
   - Build image ARM64 (`l4t-jetpack` / `l4t-pytorch`), cấu hình `uvicorn --workers 1`, chạy headless.
   - Bắn tải đồng thời (`concurrency=1, 2, 4`) vào `POST /api/v1/diagnose/stream` để kiểm chứng hàng đợi/chặn `429`/`503`, hủy SSE sạch, không OOM crash.
   - Đo benchmark `15W` và `25W`: Peak RAM (`< 5.5 GB` khi bật VLM, `< 2.5 GB` khi `ENABLE_VLM=false`), overhead `pydicom`/`lxml`/`fhir.resources`/`SQLite` (`30–50 MB`), `TTFT`, `tokens/s`, nhiệt độ (`jtop`).

**Gate 3:** Bản Docker `x86_64` hoàn thiện sẵn sàng demo/bàn giao; bản Docker `ARM64` chạy E2E ổn định trên Jetson với Peak RAM $< 5.5\text{ GB}$, có bảng benchmark đầy đủ PC vs Jetson.

---

## Giai đoạn 4: MLOps & CI/CD Tự động hóa Toàn trình (Tuần 7–8)
**Mục tiêu:** Hoàn thiện quy trình vận hành & tự động hóa (`CLO2`).

1. **Đồng bộ Model Registry (`MLflow`):**
   - Chuẩn hóa script đóng gói `artifacts/serving/` từ run tốt nhất trên `MLflow` Model Registry (`production` / `production-jetson`).
2. **Thiết lập `GitHub Actions` (`.github/workflows/`):**
   - **CI Workflow (mỗi PR/Push):** `ruff` + `pytest` (unit test split 0% leak, API contract test với `MockInferenceEngine`, **test parse DICOM `MONOCHROME1`**, **validate XML4 bằng XSD**, **validate HL7 FHIR R4 Bundle bằng `fhir.resources`**) và Frontend check (`npm ci`, `tsc --noEmit`, `npm run build`).
   - **CD Workflow:**
     - Release chính: Build `docker/Dockerfile.pc` (`x86_64`) → push GHCR/Docker Hub → smoke test `/ready` & `/api/v1/diagnose`.
     - Release mở rộng (`tag: edge-*`): Build `docker/Dockerfile.jetson` (`ARM64`) → push registry → deploy xuống Jetson (Self-Hosted Runner hoặc `Watchtower`) và chạy smoke test `/ready`.

---

## Điểm Bắt đầu Ngay Bây giờ
Để khởi động **Giai đoạn 0** cho cả 2 team (AI + Backend), các bước làm tiếp theo ngay trong repo này là:
1. Kiểm tra cấu hình Python/GPU trên PC hiện tại (và phiên bản JetPack nếu có Jetson).
2. Scaffold cấu trúc thư mục (`configs/moh_catalog.yaml`, `configs/schemas/xml4_130_byt.xsd`, `src/core/`, `src/pipeline/`, `src/standards/`, `src/storage/`, `src/backend/`, `tests/fixtures/`) kèm Pydantic schemas + `MockInferenceEngine` + `FastAPI` skeleton để đội Backend triển khai ngay luồng chuẩn hoá Bộ Y tế.
3. Tạo pipeline tải và chia tập `IU X-Ray` theo `patient_id` để đội AI chạy baseline 4 model.
