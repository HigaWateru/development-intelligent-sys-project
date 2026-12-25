# CXR-MOH Diagnostic Platform

Hệ thống chẩn đoán hình ảnh **X-Quang phổi** tích hợp **Grad-CAM (XAI)** và lớp **chuẩn hoá dữ liệu theo Bộ Y tế Việt Nam** (**DICOM**, **ICD-10**, **XML4 Quyết định 130/QĐ-BYT**, **HL7 FHIR R4**).

Xem tài liệu thiết kế tại:
- [docs/spec.md](docs/spec.md) — Đặc tả kỹ thuật End-to-End.
- [docs/plan.md](docs/plan.md) — Kế hoạch triển khai chi tiết.
- [docs/CHANGELOG.md](docs/CHANGELOG.md) — Lịch sử thay đổi phiên bản.

## 1. Cấu trúc chính

```text
backend/                        # Backend Track (FastAPI + Chuẩn Bộ Y tế + AI Engine Adapter)
  main.py                       # Entrypoint: uvicorn backend.main:app --workers 1
  app.py                        # FastAPI app factory, lifespan, CORS, middleware
  concurrency.py                # Semaphore(1) + bounded queue guard
  service.py                    # Stage 0 -> 3 orchestration & SSE streaming
  routers/                      # health, models, diagnose, reports
  core/                         # config, errors, logging, Pydantic v2 schemas
  pipeline/                     # BaseInferenceEngine, MockEngine, RealONNXEngine, VLM runner, bundle validator
  standards/                    # dicom_handler, icd10_mapper, vn_report_template, xml130_exporter, fhir_exporter
  storage/                      # ReportStoreProtocol & SQLite (aiosqlite)
frontend/                       # Frontend Track (React 18 + TypeScript + Vite + Tailwind CSS)
ai/                             # AI Track (Offline Training & Edge Optimization)
  classification/               # Nhánh 1 (CLO1): 4 models + Grad-CAM
  report_gen/                   # Nhánh 2 (Optional): VLM LoRA
  edge/                         # Export ONNX/TensorRT/4-bit & Jetson benchmark
configs/
  moh_catalog.yaml              # Ánh xạ 14 nhãn CheXpert ↔ Tiếng Việt ↔ ICD-10 ↔ Mã DVKT BYT
  schemas/xml4_130_byt.xsd      # XSD kiểm tra XML Bảng 4 (Quyết định 130/QĐ-BYT)
artifacts/serving/              # Nơi đặt model bundle đã export (không push trọng số nặng lên Git)
docker/                         # Dockerfile.pc, Dockerfile.frontend, Dockerfile.jetson, docker-compose.yml
tests/                          # Automated tests: DICOM MONOCHROME1, XML4 XSD, FHIR R4, AI integration, API contract
```

## 2. Chạy nhanh trên Windows (PowerShell)

> **Lưu ý khi mới `git clone`:** Tệp `.env.example` mặc định đặt `ENGINE_MODE=mock`. Thành viên Backend / Frontend / Tester có thể chạy đầy đủ API và Web UI ngay mà **không cần GPU** hay tải bộ trọng số model nặng trong `artifacts/serving/`.

### Backend (`FastAPI`)
```powershell
uv venv --python 3.12
uv pip install -e ".[dev]"
Copy-Item .env.example .env
.venv\Scripts\uvicorn.exe backend.main:app --reload --workers 1 --port 8000
```
- Swagger UI: http://localhost:8000/docs
- Health / Ready: http://localhost:8000/health | http://localhost:8000/ready

### Frontend (`React + TypeScript + Vite`)
```powershell
cd frontend
npm install
npm run dev
```
- Web UI: http://localhost:5173

### Chạy bằng Docker Compose (Docker Desktop on Windows)
```powershell
docker compose -f docker/docker-compose.yml up --build
```
- Web UI: http://localhost:3000 | API: http://localhost:8000

## 3. Kiểm thử tự động
```powershell
.venv\Scripts\ruff.exe check backend ai tests
.venv\Scripts\pytest.exe -v
cd frontend; npx tsc --noEmit; npm run build
```
*(Nếu chưa cài nhóm `.[ai]` / `.[vlm]` hoặc chưa có dữ liệu `data/processed/`, các test phụ thuộc sẽ tự động skip).*

## 4. Hướng dẫn gắn Model AI thật (không cần sửa code Backend)
Do trọng số model nặng được `.gitignore` bỏ qua, thành viên chạy suy luận thật cần lấy thư mục `artifacts/serving/` từ link chia sẻ của nhóm (hoặc chạy pipeline export từ `ai/`) rồi thực hiện:
1. Đặt bundle vào `artifacts/serving/` theo hướng dẫn tại [artifacts/serving/README.md](artifacts/serving/README.md).
2. Cài thêm AI runtime:
   - Chỉ chạy Classifier ONNX: `uv pip install -e ".[ai]"`
   - Chạy kèm VLM (`ENABLE_VLM=true`): `uv pip install -e ".[ai,vlm]"`
3. Kiểm tra bundle bằng CLI:
   ```powershell
   .venv\Scripts\python.exe -m backend.pipeline.bundle --validate ./artifacts/serving --catalog ./configs/moh_catalog.yaml
   ```
4. Đổi cấu hình trong `.env`:
   ```env
   ENGINE_MODE=real
   ENABLE_VLM=false   # bật true kèm VLM_API_URL khi chạy VLM sidecar
   ```
5. Khởi động lại `uvicorn`. Backend sẽ tự nạp `model.onnx` (hỗ trợ cả CNN CAM lẫn ViT `Attention Rollout` / `token_norm`).
