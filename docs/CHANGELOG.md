# Changelog

Mọi thay đổi đáng chú ý của dự án **CXR-MOH Diagnostic Platform** được ghi lại trong tệp này.

Định dạng tuân theo [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) và đánh phiên bản theo [Semantic Versioning](https://semver.org/).

## [0.1.0] - 2026-12-22

### Added (Thêm mới)

#### Cấu hình dự án & Chuẩn Bộ Y tế
- Khởi tạo các tệp cấu hình gốc: `pyproject.toml`, `.env.example`, `.gitignore`, `README.md` và `configs/serving.yaml`.
- Thêm `configs/moh_catalog.yaml`: ánh xạ đầy đủ 14 nhãn CheXpert / IU X-Ray sang tên tiếng Việt lâm sàng, mã **ICD-10 Bộ Y tế**, mẫu câu `MO_TA`/`KET_LUAN`, mã dịch vụ kỹ thuật CĐHA mặc định (`18.0012.0123`) và mã LOINC (`36643-5`).
- Thêm `configs/schemas/xml4_130_byt.xsd`: XSD 1.0 schema kiểm tra tự động cấu trúc **XML Bảng 4 (`XML4`)** theo **Quyết định 130/QĐ-BYT**.

#### Backend Core & Pluggable AI Pipeline (`src/core/`, `src/pipeline/`)
- Thêm `src/core/`:
  - `config.py`: `Settings` (`pydantic-settings`) đọc biến môi trường từ `.env`.
  - `errors.py`: `ErrorCode` gồm 10 mã lỗi chuẩn (`INVALID_IMAGE_FORMAT`, `INVALID_DICOM_FILE`, `IMAGE_TOO_LARGE`, `QUEUE_FULL`, `MODEL_NOT_READY`, `INFERENCE_TIMEOUT`, `REPORT_NOT_FOUND`, `REPORT_NOT_FINALIZED`, `SCHEMA_VALIDATION_FAILED`, `INTERNAL_ERROR`), `AppError` và exception handlers trả envelope thống nhất.
  - `logging.py`: cấu hình logging có cấu trúc không chứa PHI.
  - `schemas.py`: toàn bộ Pydantic v2 schemas cho chẩn đoán, metadata DICOM, báo cáo song ngữ, duyệt bác sĩ, danh mục ICD-10 và health/readiness.
- Thêm `src/pipeline/`:
  - `interface.py`: `BaseInferenceEngine` (bổ sung `cancel_event: threading.Event | None` cho `stream_report`) và `VlmRunnerProtocol`.
  - `heatmap.py`: tiện ích tạo overlay Grad-CAM/CAM bằng NumPy + Pillow, tự động giới hạn kích thước tối đa `512x512`.
  - `bundle.py`: `ModelBundleLoader` đọc cấu trúc `artifacts/serving/` (`manifest.json`, `classifier/`, `vlm/`).
  - `mock_engine.py`: `MockInferenceEngine` phục vụ phát triển Backend/UI và CI độc lập (hỗ trợ SSE streaming có `cancel_event`).
  - `onnx_engine.py`: `RealInferenceEngine` nạp `model.onnx` (lazy import `onnxruntime`), hỗ trợ cả single-output và dual-output gradient-free CAM qua `cam_weights.npy`.
  - `factory.py`: khởi tạo engine theo `ENGINE_MODE` (`mock` / `real`).
- Tạo các thư mục khung hướng dẫn cho đội AI: `artifacts/serving/README.md`, `src/classification/`, `src/report_gen/`, `src/edge/`, `data/README.md`.

#### Lớp chuẩn hoá dữ liệu Bộ Y tế & Lưu trữ nhẹ (`src/standards/`, `src/storage/`)
- `src/standards/dicom_handler.py`: hỗ trợ first-class `.dcm` (`pydicom`, giới hạn `25 MB`) và `.png`/`.jpg`/`.jpeg` (`15 MB`); xử lý `RescaleSlope`/`RescaleIntercept`, `WindowCenter`/`WindowWidth` (fallback percentile `1%–99%`), đảo ngược `MONOCHROME1` → `MONOCHROME2`, trích metadata kỹ thuật và ẩn danh PHI theo `DICOM PS3.15`.
- `src/standards/icd10_mapper.py`: nạp `configs/moh_catalog.yaml`, bổ sung tên tiếng Việt + mã ICD-10 vào dự đoán và giải quyết mã dịch vụ kỹ thuật BYT.
- `src/standards/vn_report_template.py`: sinh bản nháp `MO_TA` / `KET_LUAN` tiếng Việt chuẩn từ nhãn dương tính + ICD-10 (fallback khi `ENABLE_VLM=false` hoặc VLM timeout).
- `src/standards/xml130_exporter.py`: xuất **XML4** chuẩn UTF-8 bọc `<![CDATA[...]]>` cho `MO_TA` và `KET_LUAN`, tự động validate bằng `configs/schemas/xml4_130_byt.xsd`.
- `src/standards/fhir_exporter.py`: xuất và validate **HL7 FHIR R4 Bundle** (`ImagingStudy`, `Observation`, `DiagnosticReport` với LOINC `36643-5` và ICD-10 `CodeableConcept`) bằng `fhir.resources` (ưu tiên `R4B`, tương thích cả v7.x và v8.x).
- `src/storage/database.py`: lưu trữ nhẹ bằng SQLite bất đồng bộ (`aiosqlite`) cho bảng `reports` và `audit_logs`, tuyệt đối không lưu ảnh X-quang gốc xuống đĩa.

#### FastAPI Serving (`src/backend/`)
- `concurrency.py`: `InferenceQueueGuard` (`asyncio.Semaphore(1)` + bounded queue trả `429 QUEUE_FULL` kèm header `Retry-After`).
- `service.py`: `DiagnosisService` điều phối đầy đủ Stage 0 → Stage 3 cho cả `/diagnose` và `/diagnose/stream` (SSE `metadata` → `classification` → `report_token` → `report_complete`, kiểm tra `request.is_disconnected()` để hủy VLM ngay khi client ngắt kết nối).
- `routers/`:
  - `health.py`: `GET /health`, `GET /ready`.
  - `models.py`: `GET /api/v1/models`, `GET /api/v1/catalog/icd10`.
  - `diagnose.py`: `POST /api/v1/diagnose`, `POST /api/v1/diagnose/stream`.
  - `reports.py`: `GET /api/v1/reports`, `GET /api/v1/reports/{report_id}`, `PATCH /api/v1/reports/{report_id}/review`, `GET /api/v1/reports/{report_id}/export?format=xml130|fhir_json&allow_preliminary=false` (chặn `409 REPORT_NOT_FINALIZED` nếu xuất XML4 khi chưa ký `final`, trừ khi bật `allow_preliminary=true`).
- `app.py`, `main.py`: cấu hình `lifespan`, CORS, middleware gắn `X-Request-ID`, và exception handlers.

#### Frontend (`frontend/` — React + TypeScript — Demo)
> **Lưu ý:** Phần `frontend/` hiện tại chỉ là bản **demo / prototype do AI tạo** để kiểm thử API Backend (chưa kết hợp/tích hợp với giao diện chính thức của nhóm). Phạm vi phụ trách hiện tại của tác giả chỉ bao gồm **Backend**.

- Khởi tạo ứng dụng **React 18 + TypeScript (strict mode) + Vite + Tailwind CSS**.
- `src/types/api.ts` và `src/api/client.ts`: typed client đồng bộ schema Backend, SSE `POST` parser dùng `fetch` + `ReadableStream` + `AbortController`.
- `src/components/`:
  - `Header.tsx`: trạng thái API live (`/ready`), chế độ engine/VLM, RAM sử dụng và chuyển tab `Chẩn đoán mới` / `Lịch sử phiếu`.
  - `ImageCanvasViewer.tsx`: upload `.dcm`/`.png`/`.jpg`, nhập `MA_LK`/`Patient ID`/`MA_DICH_VU`, HTML5 `<canvas>` overlay ảnh X-quang + `heatmap_base64` kèm slider opacity, dải metadata DICOM.
  - `PredictionPanel.tsx`: biểu đồ xác suất 14 bệnh lý vượt ngưỡng kèm tên tiếng Việt và mã ICD-10.
  - `DoctorReviewPanel.tsx`: hiển thị báo cáo gốc tiếng Anh (nếu bật VLM), khung chỉnh sửa `MO_TA`/`KET_LUAN` tiếng Việt, chọn nhiều mã ICD-10, nhập `MA_BS_DOC_KQ`, nút ký xác nhận (`preliminary` → `final` → `amended`), modal xem trước và tải xuống **XML4** / **HL7 FHIR R4**, cảnh báo miễn trừ trách nhiệm y khoa.
  - `ReportHistoryPanel.tsx`: bảng lịch sử phiếu từ SQLite, hỗ trợ mở lại để duyệt và xuất file.

#### Docker, CI/CD & Kiểm thử tự động
- `docker/`: `Dockerfile.pc` (Backend `x86_64` chính), `Dockerfile.frontend` (React build + Nginx SPA & reverse proxy tắt buffering cho SSE), `nginx.conf`, `Dockerfile.jetson` (ARM64 L4T template), `docker-compose.yml`.
- `.github/workflows/ci.yml`: CI cho Backend (`ruff check`, `pytest`) và Frontend (`npm install`, `tsc --noEmit`, `npm run build`).
- `tests/`:
  - `fixtures/dicom_factory.py`: tạo ảnh DICOM giả lập (`MONOCHROME1` và `MONOCHROME2`) phục vụ CI không cần dữ liệu bệnh nhân.
  - `test_dicom_handler.py`: kiểm thử PNG/JPEG, DICOM `MONOCHROME2`, đảo ngược `MONOCHROME1`, ẩn danh PHI, từ chối file lỗi và vượt dung lượng.
  - `test_moh_standards.py`: kiểm thử `icd10_mapper`, `vn_report_template`, validate `XML4` bằng XSD và validate `HL7 FHIR R4 Bundle`.
  - `test_api_contract.py`: kiểm thử toàn trình API, luồng `409 REPORT_NOT_FINALIZED` → ký `final` → xuất XML4/FHIR R4, chuỗi sự kiện SSE, `429 QUEUE_FULL`, `404 REPORT_NOT_FOUND`.

### Changed (Cập nhật)
- Nâng cấp `docs/spec.md` và `docs/plan.md`:
  - Chuyển chiến lược triển khai sang **Dual-Mode**: `x86_64` Docker làm bản bàn giao chính, **Jetson Orin Nano Super (`ARM64`)** làm mục tiêu edge-ready.
  - Bổ sung cờ điều khiển `ENABLE_VLM` và tầng chuẩn hoá dữ liệu Bộ Y tế (`src/standards/`, `src/storage/`, quy trình Human-in-the-Loop `preliminary` → `final`).
  - Mở rộng XAI tương thích ONNX cho cả 4 kiến trúc CLO1 (dual-output gradient-free CAM cho CNN và `Attention Rollout` cho `ViT`).
  - Cố định công nghệ Frontend sang **React + TypeScript** (loại bỏ toàn bộ tham chiếu `Streamlit`).

### Fixed (Sửa lỗi trong quá trình kiểm thử)
- **`src/standards/fhir_exporter.py`**: chuẩn hoá resource `id` (thay `_` bằng `-` qua `fhir_report_slug`) để tuân thủ regex FHIR R4 `^[A-Za-z0-9\-.]+$` trên `fhir.resources==8.4.0`.
- **`src/standards/dicom_handler.py`**: tách dòng vượt 100 ký tự theo quy tắc `ruff`.
- **`tests/fixtures/dicom_factory.py` & `pyproject.toml`**: loại bỏ cảnh báo deprecated của `pydicom` 3.x (`is_little_endian`, `is_implicit_VR`, `write_like_original` → `enforce_file_format=True`) và cấu hình `asyncio_default_fixture_loop_scope = "function"`.

### Verified (Kết quả kiểm thử)
- **Backend lint:** `.venv\Scripts\ruff.exe check src tests` → `All checks passed!`
- **Backend tests:** `.venv\Scripts\pytest.exe -v` → `13 passed, 1 warning in 2.25s` (1 warning deprecation nội bộ từ `starlette.testclient`).
- **Live smoke test (`uvicorn`):** `/health`, `/ready` (`ram_used_mb: 89.4`), `/api/v1/catalog/icd10` (`pathologies=14`, `default_service=18.0012.0123`) đều trả `200 OK`.
- **Frontend:** `npm install` (`0 vulnerabilities`), `npx tsc --noEmit` (0 lỗi), `npm run build` (build `frontend/dist/` thành công trong `1.52s`).

### Notes (Ghi chú)
- **Phạm vi hiện tại:** Tác giả chỉ tập trung triển khai phần **Backend** (`src/core/`, `src/pipeline/`, `src/standards/`, `src/storage/`, `src/backend/`).
- **Trạng thái Frontend:** Thư mục `frontend/` hiện chỉ là bản **demo do AI sinh ra** phục vụ minh hoạ và test nhanh API/SSE/xuất XML4 & FHIR R4, **chưa tích hợp** với bản Frontend chính thức do thành viên Frontend của nhóm đảm nhiệm.

## [0.1.1] - 2026-12-22

### Added (Hoàn thiện Backend tích hợp Model AI)
- `src/pipeline/heatmap.py`: bổ sung XAI cho `ViT` gồm `compute_vit_attention_rollout` (hỗ trợ cả tensor attention 4D/5D) và `compute_vit_token_cam` (tự loại bỏ `[CLS]` token).
- `src/pipeline/report_parser.py`: thêm `parse_radiology_report`, `StreamingSectionTracker` (tách `Findings`/`Impression` an toàn qua ranh giới token) và `build_vlm_prompt`.
- `src/pipeline/vlm_runner.py`: thêm `OpenAICompatibleVlmRunner` tương thích `MLC-LLM`, `llama-server` (`llama.cpp`), `vLLM`, `Ollama` kèm `cancel_event` ngắt HTTP stream ngay khi client đóng SSE.
- `src/pipeline/bundle.py`: bổ sung xác thực checksum SHA-256 (`verify_bundle_checksums`), kiểm tra nhãn theo `moh_catalog.yaml`, và CLI `python -m src.pipeline.bundle --validate ./artifacts/serving`.
- `src/storage/interface.py`: thêm `ReportStoreProtocol` để dễ dàng thay SQLite bằng PostgreSQL về sau.
- `tests/test_ai_integration.py`: kiểm thử `RealInferenceEngine` (TorchXRayVision `[-1024, 1024]` + CNN CAM), `ViT` XAI, checksum bundle, report parser/tracker, và VLM streaming/cancel.

### Changed (Cập nhật)
- `src/pipeline/onnx_engine.py`: hỗ trợ song song `normalize_mode="imagenet"` và `"torchxrayvision"`, tự động chọn XAI (`cam` / `attention_rollout` / `token_norm`), warm-up forward pass khi khởi động, và kiểm tra checksum tùy chọn (`VERIFY_BUNDLE_CHECKSUMS`).
- `src/pipeline/factory.py` & `src/core/config.py` & `.env.example`: tự động kết nối `OpenAICompatibleVlmRunner` qua `VLM_API_URL`, `VLM_API_KEY`, `VLM_MODEL_NAME`.
- `src/storage/database.py`: bật SQLite WAL + foreign keys, thêm cột/index `patient_id` (kèm auto-migration `ALTER TABLE` cho DB cũ), và thêm `add_audit_log(...)`.
- `src/backend/service.py` & `src/backend/routers/reports.py` & `src/core/schemas.py`: hỗ trợ lọc `GET /api/v1/reports?patient_id=...`, chế độ nhanh `generate_report=false` (`source="disabled"`), thêm `raw_text`, bắt buộc `ma_bs_doc_kq` khi chốt `final`/`amended`, và ghi `audit_logs` cho mọi lần xuất `XML4`/`FHIR R4`.
- `pyproject.toml`: chuyển `httpx>=0.27` sang `dependencies` chính cho `OpenAICompatibleVlmRunner`.
- `artifacts/serving/README.md`: bổ sung đặc tả `manifest.json`, `preprocess.json`, shape dual-output ONNX cho cả 4 model CLO1, cấu hình VLM sidecar và lệnh CLI validate.

## [0.2.0] - 2026-12-22

### Changed (Tái cấu trúc thư mục đối xứng `backend/`, `frontend/`, `ai/`)
- Loại bỏ thư mục bao ngoài `src/` gây bất đối xứng với `frontend/`, chuyển sang cấu trúc monorepo rõ ràng theo từng track:
  - **`backend/`**: gom toàn bộ FastAPI (`main.py`, `app.py`, `concurrency.py`, `service.py`, `routers/`) cùng các package `core/`, `pipeline/`, `standards/`, `storage/`. Entrypoint mới: **`uvicorn backend.main:app --workers 1`**.
  - **`frontend/`**: giữ nguyên cấu trúc chuẩn Vite (`frontend/src/`) — vẫn là bản demo do AI tạo.
  - **`ai/`**: tách riêng khu vực huấn luyện & tối ưu offline cho đội AI (`ai/classification/`, `ai/report_gen/`, `ai/edge/`).
- Cập nhật toàn bộ **25 file Python** (trong `backend/` và `tests/`) từ namespace `src.*` sang `backend.*`.
- Cập nhật đóng gói & CI/CD:
  - `pyproject.toml`: `include = ["backend*", "ai*"]`.
  - `docker/Dockerfile.pc` & `docker/Dockerfile.jetson`: `COPY backend ./backend` và `CMD ["uvicorn", "backend.main:app", ...]`.
  - `.github/workflows/ci.yml`: `ruff check backend ai tests`.
- Đồng bộ đường dẫn & hướng dẫn trong `README.md`, `artifacts/serving/README.md`, `ai/*/README.md`, `docs/spec.md`, và `docs/plan.md`.
- Lệnh kiểm tra model bundle mới: `python -m backend.pipeline.bundle --validate ./artifacts/serving --catalog ./configs/moh_catalog.yaml`.

### Notes (Ghi chú)
- Các mục `[0.1.0]` và `[0.1.1]` phía trên giữ nguyên đường dẫn `src/*` như lịch sử tại thời điểm ghi nhận.
