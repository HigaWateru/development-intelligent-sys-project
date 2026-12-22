# CXR-MOH Diagnostic Platform

Hệ thống chẩn đoán hình ảnh **X-Quang phổi** tích hợp **Grad-CAM (XAI)** và lớp **chuẩn hoá dữ liệu theo Bộ Y tế Việt Nam** (**DICOM**, **ICD-10**, **XML4 Quyết định 130/QĐ-BYT**, **HL7 FHIR R4**).

Xem tài liệu thiết kế chi tiết tại:
- [docs/spec.md](docs/spec.md) — Đặc tả kỹ thuật End-to-End.
- [docs/plan.md](docs/plan.md) — Kế hoạch triển khai song song AI / Backend / Frontend.

## 1. Cấu trúc chính

```text
configs/
  moh_catalog.yaml              # Ánh xạ 14 nhãn CheXpert ↔ Tiếng Việt ↔ ICD-10 ↔ Mã DVKT BYT
  schemas/xml4_130_byt.xsd      # XSD kiểm tra XML Bảng 4 (Quyết định 130/QĐ-BYT)
src/
  core/                         # Config, error codes, logging, Pydantic v2 schemas
  pipeline/                     # BaseInferenceEngine, MockInferenceEngine, RealInferenceEngine (ONNX + CAM)
  standards/                    # dicom_handler, icd10_mapper, vn_report_template, xml130_exporter, fhir_exporter
  storage/                      # SQLite nhẹ (aiosqlite) lưu phiếu & audit log (không lưu ảnh gốc)
  backend/                      # FastAPI app, concurrency guard, SSE streaming, routers
  classification/               # Khu vực đội AI (Nhánh 1: 4 models + Grad-CAM)
  report_gen/                   # Khu vực đội AI (Nhánh 2: VLM LoRA, tùy chọn ENABLE_VLM)
  edge/                         # Script tối ưu ONNX/TensorRT/4-bit cho Jetson Orin Nano Super
frontend/                       # React 18 + TypeScript + Vite + Tailwind CSS
docker/                         # Dockerfile.pc, Dockerfile.frontend, Dockerfile.jetson, docker-compose.yml
tests/                          # Automated tests: DICOM MONOCHROME1, XML4 XSD, FHIR R4, API contract
```

## 2. Chạy nhanh trên máy local

### Backend (`FastAPI`)
```powershell
uv venv --python 3.12
uv pip install -e ".[dev]"
Copy-Item .env.example .env
.venv\Scripts\uvicorn.exe src.backend.main:app --reload --workers 1 --port 8000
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

### Chạy bằng Docker Compose
```bash
docker compose -f docker/docker-compose.yml up --build
```
- Web UI: http://localhost:3000 | API: http://localhost:8000

## 3. Kiểm thử tự động
```powershell
.venv\Scripts\ruff.exe check src tests
.venv\Scripts\pytest.exe -v
cd frontend; npx tsc --noEmit; npm run build
```

## 4. Hướng dẫn gắn Model AI thật (không cần sửa code Backend)
1. Đặt bundle đã export từ **MLflow** vào `artifacts/serving/` theo hướng dẫn tại [artifacts/serving/README.md](artifacts/serving/README.md).
2. Cài thêm AI runtime: `pip install -e ".[ai]"`.
3. Đổi cấu hình trong `.env`:
   ```env
   ENGINE_MODE=real
   ENABLE_VLM=false   # bật true khi đã cắm VlmRunnerProtocol
   ```
4. Khởi động lại `uvicorn`. Backend sẽ tự nạp `model.onnx` (hỗ trợ cả dual-output gradient-free CAM từ `cam_weights.npy`).
