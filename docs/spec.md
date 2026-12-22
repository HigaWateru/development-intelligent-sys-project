# Đặc tả Kỹ thuật Hệ thống End-to-End (Technical Specification)

**Tên dự án:** Hệ thống Chẩn đoán Hình ảnh X-Quang Phổi & Tự động Sinh Báo cáo Y khoa End-to-End (PC-First, Jetson-Ready)  
**Kiến trúc triển khai:**  
- **Training & MLOps (Offline/PC GPU):** PC có GPU rời NVIDIA CUDA + `MLflow` (Tracking & Model Registry).  
- **Edge Serving & Backend (Production/Jetson):** NVIDIA Jetson Orin Nano Super (**8GB Unified RAM**, 67 TOPS INT8 @ 25W) chạy container `FastAPI` + Inference Engine.

---

## 1. Tổng quan Kiến trúc End-to-End

Hệ thống được chia thành 5 tầng liên thông từ dữ liệu đến ứng dụng người dùng, tách biệt rõ môi trường **Training** và **Edge Serving** để không làm quá tải Jetson:

```text
[1. Data & Training (PC GPU)]
   IU X-Ray (patient-level split)
      ├─► Nhánh 1: 4 Models (DenseNet121, ResNet50, EfficientNet-B4, ViT) + Grad-CAM/CAM
      └─► Nhánh 2: VLM 1B-3B LoRA (InternVL2.5-1B/2B hoặc Qwen2.5-VL-3B)
            │
            ▼ (Export ONNX/FP16 + Quantize 4-bit + Đăng ký MLflow Model Registry)
[2. CI/CD Pipeline (GitHub Actions)]
   Unit/API Tests ─► Build ARM64 L4T Docker Image ─► Push Registry (GHCR/Docker Hub)
            │
            ▼ (Pull Image & Model Bundle)
[3. Edge Serving trên Jetson Orin Nano Super (8GB RAM, workers=1)]
   Frontend (React/Streamlit) ◄── HTTP / SSE Streaming ──► FastAPI Backend
                                                              ├─► Concurrency Guard (Queue + Lock)
                                                              ├─► Stage 1: Classifier + Heatmap (<0.5s)
                                                              └─► Stage 2: VLM 4-bit Token Streamer
```

---

## 2. Đặc tả Dữ liệu & Huấn luyện Mô hình (AI Track)

### 2.1 Dữ liệu & Quy tắc Chống Rò rỉ
- **Bộ dữ liệu chính:** **IU X-Ray** (~7,470 ảnh thuộc ~3,955 ca bệnh) có cặp ảnh X-quang và báo cáo gồm `Findings` và `Impression`. (Cấu trúc loader trừu tượng hóa để mở rộng sang `CheXpert` / `MIMIC-CXR` khi cần).
- **Chia tập theo `patient_id` / `study_id`:** Tỷ lệ `70% Train / 15% Val / 15% Test`, **0% bệnh nhân trùng lặp** giữa các tập.
- **Lọc & Chuẩn hóa ảnh:**
  - Ưu tiên ảnh thẳng (`PA` / `AP`) làm đầu vào chuẩn cho cả 2 nhánh.
  - Chuẩn benchmark thống nhất: `224x224` cho cả 4 model (`DenseNet121`, `ResNet50`, `EfficientNet-B4`, `ViT`); bổ sung 1 thử nghiệm ablation `EfficientNet-B4` ở `380x380`.
- **Gán nhãn đa nhãn (Multi-label):** Trích xuất nhãn bệnh chuẩn hóa từ báo cáo gốc (`CheXbert` hoặc `NegBio/CheXpert labeler`) để huấn luyện Nhánh 1 và tính chỉ số lâm sàng cho Nhánh 2.

### 2.2 Nhánh 1: Classification & Explainable AI (CLO1)
- **4 kiến trúc so sánh:**
  1. `DenseNet121` (khởi tạo `TorchXRayVision` và/hoặc `ImageNet` làm baseline X-quang chuẩn).
  2. `ResNet50` (`timm` pretrained).
  3. `EfficientNet-B4` (`timm` pretrained).
  4. `ViT` (`vit_small_patch16_224` / `vit_base_patch16_224` qua `timm`).
- **Fine-tuning:** `BCEWithLogitsLoss` với `pos_weight` tính trên tập Train, chọn ngưỡng tối ưu (per-class threshold) trên tập Val theo F1/Youden index.
- **Explainable AI (Tương thích Jetson):**
  - CNN (`ResNet50`, `DenseNet121`, `EfficientNet-B4`): `Grad-CAM` trên tầng conv cuối; bổ sung **gradient-free CAM** cho mạng có Global Average Pooling (`ResNet50`, `DenseNet121`) để chạy forward-only được trên ONNX/TensorRT.
  - `ViT`: reshape patch tokens sau `LayerNorm` cuối (bỏ `[CLS]`) hoặc `Attention Rollout`.
  - Khi deploy production lên Jetson chỉ nạp **1 model tốt nhất** ở dạng ONNX FP16 / PyTorch gọn nhẹ ($\le 350\text{ MB}$ RAM).

### 2.3 Nhánh 2: Radiology Report Generation (VLM + LoRA)
- **Kiến trúc chọn:** VLM gọn nhẹ tách bước với Nhánh 1 (tương thích sẵn runtime 4-bit trên Jetson thay vì tự chế adapter):
  - **Ưu tiên 1:** `InternVL2.5-1B` hoặc `InternVL2.5-2B` (an toàn RAM nhất trên Jetson 8GB).
  - **Ưu tiên 2:** `Qwen2.5-VL-3B` (đối chiếu chất lượng báo cáo vs độ căng RAM).
- **Fine-tuning (Không train từ đầu):** Giữ weights pretrained, dùng **PEFT LoRA** (`r=8` hoặc `16`, `lora_alpha=16/32`) trên PC. Hỗ trợ 2 chế độ prompt: chỉ ảnh X-quang, và **Guided Prompting** (truyền kèm top nhãn dự đoán dương tính từ Nhánh 1 để giảm hallucination).
- **Đầu ra chuẩn hóa:** Luôn tách được rõ 2 phần `Findings` và `Impression`.

### 2.4 Chỉ số Đánh giá (PC & Jetson)
- **Classification:** `Macro AUC-ROC`, `Per-class AUC-ROC`, `Macro F1`, `PR-AUC`, latency, kích thước model.
- **Report Generation:**
  - Ngôn ngữ (NLG): `BLEU-1..4`, `ROUGE-L`, `METEOR`.
  - Lâm sàng (Clinical Efficacy — bắt buộc): `CheXbert F1` (Precision / Recall / Micro-F1 / Macro-F1).
- **Edge Benchmark trên Jetson (`jtop` / `tegrastats`):** Latency Nhánh 1 + Heatmap (`< 500ms`), VLM `TTFT`, `tokens/s`, tổng latency toàn ca, Peak RAM (`< 5.0–5.5 GB`), so sánh chế độ `15W` và `25W`.

---

## 3. Hợp đồng Giao tiếp AI ↔ Backend (Model Bundle & Python Interface)

Để **đội Backend triển khai song song ngay từ tuần đầu** mà không phải chờ AI train xong model, hai bên thống nhất chuẩn đóng gói artifact và abstract interface sau:

### 3.1 Cấu trúc Model Bundle (`artifacts/serving/`)
Backend đọc cấu hình từ biến môi trường `MODEL_BUNDLE_DIR` (mặc định `./artifacts/serving`):

```text
artifacts/serving/
├── manifest.json                  # Version bundle, model names, checksums, ngày export
├── classifier/
│   ├── model.onnx                 # Hoặc model.pt / model.engine
│   ├── cam_weights.npy            # (Nếu dùng gradient-free CAM)
│   ├── labels.json                # Danh sách tên nhãn theo đúng index output
│   ├── thresholds.json            # Ngưỡng phân loại tối ưu theo từng nhãn
│   └── preprocess.json            # input_size (224), mean, std, color_space ("RGB"/"L")
└── vlm/
    ├── model_4bit/                # Thư mục weights đã merge LoRA + lượng tử hóa 4-bit (AWQ/GGUF/MLC)
    ├── generation_config.json     # max_new_tokens, temperature, top_p, stop_tokens
    └── prompt_template.txt        # Template prompt chuẩn (hỗ trợ biến {classifier_hints})
```

### 3.2 Giao diện Python Engine (`src/pipeline/interface.py`)
Backend chỉ gọi qua interface chuẩn (có sẵn **`MockInferenceEngine`** trả dữ liệu giả lập chuẩn schema cho giai đoạn phát triển Backend):

```python
class BaseInferenceEngine(Protocol):
    def health(self) -> EngineHealth: ...
    def get_model_info(self) -> ModelMetadata: ...
    def predict_classification(
        self, image_bytes: bytes, include_heatmap: bool = True
    ) -> ClassificationResult: ...
    def stream_report(
        self,
        image_bytes: bytes,
        classification_hints: list[DiseasePrediction] | None = None,
    ) -> Iterator[ReportStreamChunk]: ...
```

---

## 4. Đặc tả Backend API & Serving trên Jetson (Backend Track)

### 4.1 Tech Stack & Quy tắc Vận hành trên Jetson 8GB RAM
- **Framework:** `FastAPI` + `Uvicorn` + `Pydantic v2`.
- **Cấu hình bắt buộc trên Jetson Orin Nano Super:**
  - Chạy **đúng 1 worker process (`--workers 1`)**: tuyệt đối không spawn nhiều worker uvicorn vì mỗi worker sẽ load lại model gây tràn 8GB Unified RAM.
  - **Concurrency Guard (`asyncio.Semaphore(1)` + Bounded Queue):** Tại một thời điểm GPU/Engine chỉ xử lý tuần tự **1 ca X-quang** (`max_queue_size` cấu hình được, gợi ý `3`). Nếu hàng đợi đầy, trả về HTTP `429` hoặc `503` kèm header `Retry-After` thay vì để request tích tụ gây OOM.
  - **Lifecycle Warm-up (`lifespan`):** Load classifier + VLM 4-bit lúc khởi động app; `/ready` chỉ trả `200 OK` sau khi warm-up xong.

### 4.2 Danh sách Endpoints (`Prefix: /api/v1`)

#### 1) Health & Readiness
- `GET /health` -> `200 OK`: Liveness check (`{"status": "alive", "uptime_s": ...}`).
- `GET /ready` -> `200 OK` hoặc `503 Service Unavailable`: Kiểm tra cả 2 model đã load xong vào memory chưa, kèm thông tin trạng thái hàng đợi (`queue_depth`, `device`, `ram_used_mb`).

#### 2) Thông tin Model
- `GET /api/v1/models` -> `200 OK`:
  ```json
  {
    "bundle_version": "v1.0.0",
    "classifier": {
      "architecture": "densenet121",
      "runtime": "onnxruntime-fp16",
      "input_size": [224, 224],
      "labels": ["Atelectasis", "Cardiomegaly", "..."],
      "thresholds": {"Atelectasis": 0.42}
    },
    "vlm": {
      "model_name": "InternVL2.5-1B-LoRA-4bit",
      "runtime": "mlc-llm",
      "max_new_tokens": 256
    }
  }
  ```

#### 3) Chẩn đoán Đầy đủ (Non-streaming)
- `POST /api/v1/diagnose`
- **Request (`multipart/form-data`):**
  - `file` *(bắt buộc)*: File ảnh X-quang (`.png`, `.jpg`, `.jpeg`; tùy chọn hỗ trợ `.dcm` ở pha mở rộng). Giới hạn dung lượng tối đa (ví dụ `15 MB`).
  - `include_heatmap` *(bool, default `true`)*
  - `generate_report` *(bool, default `true`)*
  - `use_guided_prompt` *(bool, default `true`)*: Truyền top bệnh lý từ Bước 1 vào prompt VLM.
- **Response (`200 OK`):**
  ```json
  {
    "request_id": "req_8f3a21c0",
    "classification": {
      "predictions": [
        {"label": "Cardiomegaly", "probability": 0.87, "threshold": 0.45, "positive": true},
        {"label": "Pleural Effusion", "probability": 0.74, "threshold": 0.50, "positive": true}
      ],
      "heatmap_base64": "data:image/png;base64,...",
      "latency_ms": 145.2
    },
    "report": {
      "findings": "The cardiac silhouette is enlarged...",
      "impression": "1. Cardiomegaly. 2. Bilateral pleural effusions.",
      "raw_text": "Findings: ...\nImpression: ...",
      "ttft_ms": 380.5,
      "latency_ms": 4210.0
    },
    "total_latency_ms": 4360.8,
    "model_bundle_version": "v1.0.0"
  }
  ```

#### 4) Chẩn đoán Streaming (`Server-Sent Events - SSE` — Khuyến nghị cho UI)
- `POST /api/v1/diagnose/stream`
- **Request:** Giống `/api/v1/diagnose`.
- **Response (`Content-Type: text/event-stream`):** Trả kết quả từng bước để người dùng thấy nhãn bệnh + Grad-CAM ngay dưới `0.5s`, sau đó đọc chữ stream mượt mà:
  1. `event: classification` -> Payload JSON chứa `request_id`, `predictions`, `heatmap_base64`, `latency_ms`.
  2. `event: report_token` *(nhiều lần)* -> `{"token": "The ", "section": "findings"}`.
  3. `event: report_complete` -> Payload JSON đầy đủ phần `report` (`findings`, `impression`, `ttft_ms`, `latency_ms`) và `total_latency_ms`.
  4. `event: error` *(nếu lỗi giữa chừng)* -> `{"code": "INFERENCE_TIMEOUT", "message": "..."}`.

### 4.3 Quy chuẩn Validation, Error Handling & Bảo mật Cơ bản
- **Validate ảnh đầu vào:** Kiểm tra MIME + magic bytes + decode thành công bằng Pillow/OpenCV trước khi đẩy vào hàng đợi GPU; từ chối ảnh hỏng/quá kích thước với HTTP `400`/`413`/`422`.
- **Mã lỗi thống nhất:**
  ```json
  {
    "error": {
      "code": "QUEUE_FULL",
      "message": "Edge device inference queue is full. Please retry shortly.",
      "request_id": "req_8f3a21c0"
    }
  }
  ```
  Các mã lỗi chuẩn: `INVALID_IMAGE_FORMAT`, `IMAGE_TOO_LARGE`, `QUEUE_FULL` (`429`/`503`), `MODEL_NOT_READY` (`503`), `INFERENCE_TIMEOUT` (`504`), `INTERNAL_ERROR` (`500`).
- **Quyền riêng tư dữ liệu y tế:** Không lưu trữ ảnh X-quang của bệnh nhân xuống ổ cứng lâu dài ở chế độ mặc định (xử lý in-memory; nếu bật debug/audit log phải tắt hoặc ẩn danh theo cấu hình `SAVE_INFERENCE_ARTIFACTS=false`).

---

## 5. Giao diện Web, MLOps & CI/CD End-to-End

### 5.1 Frontend (`React` hoặc `Streamlit`)
- Gọi `POST /api/v1/diagnose/stream` qua `fetch` + SSE parser.
- Bố cục màn hình chính:
  - Cột trái: Upload ảnh X-quang + slider chỉnh độ mờ (opacity) đè lớp `heatmap_base64` lên ảnh gốc.
  - Cột phải trên: Bảng xác suất các bệnh lý (highlight nhãn vượt `threshold`).
  - Cột phải dưới: Khung văn bản stream trực tiếp `Findings` và `Impression` + nút Export JSON/PDF báo cáo + hiển thị cảnh báo miễn trừ trách nhiệm y khoa (*"AI-assisted screening only, not a replacement for radiologist diagnosis"*).

### 5.2 MLOps & CI/CD (CLO2)
- **Tracking & Registry (`MLflow`):**
  - Log toàn bộ params, metrics (`AUC-ROC`, `ROUGE-L`, `CheXbert F1`), confusion matrix và `artifacts/serving/` sau mỗi lần train trên PC.
  - Gắn tag `production-jetson` cho bundle đạt chuẩn để bước đóng gói tự động lấy đúng version.
- **CI/CD (`GitHub Actions`):**
  - **PR / Push CI:** Chạy `pytest` (unit test data split, schema validation, API contract test với `MockInferenceEngine`, lint `ruff`).
  - **Release CD:** Build Docker image ARM64 cho Jetson (base `nvcr.io/nvidia/l4t-jetpack` hoặc `dustynv/l4t-pytorch`), đóng gói kèm model bundle -> push lên GHCR/Docker Hub -> GitHub Self-Hosted Runner trên Jetson (hoặc `Watchtower`) tự kéo image mới về restart container và chạy smoke test `/ready`.

---

## 6. Ngân sách Tài nguyên & Cấu trúc Repo End-to-End

### 6.1 Ngân sách RAM trên Jetson Orin Nano Super (8GB Unified RAM)
*Khuyến nghị chạy chế độ headless (`multi-user.target`) khi phục vụ chính thức để có ~6.2–6.5 GB RAM trống:*
- OS + CUDA/Runtime + `FastAPI` (`workers=1`): `~1.6 – 2.2 GB`
- Nhánh 1 (`Classifier ONNX/PyTorch + CAM`): `~0.15 – 0.35 GB`
- Nhánh 2 (`VLM 4-bit + KV Cache`): `~1.6 – 2.8 GB`
- Buffer an toàn tránh OOM: `>= 1.0 GB`
- **Mục tiêu Peak RAM toàn hệ thống:** **$< 5.5\text{ GB}$**

### 6.2 Cấu trúc Thư mục Repo Chuẩn
```text
├── configs/                    # YAML configs cho train, eval, serving, jetson limits
├── data/                       # Scripts tải/tiền xử lý IU X-Ray, chia split theo patient_id
├── docs/
│   ├── spec.md                 # Đặc tả kỹ thuật End-to-End (file này)
│   └── plan.md                 # Kế hoạch triển khai song song AI + Backend + Edge
├── artifacts/                  # Thư mục local chứa model bundle (gitignore weights nặng)
├── src/
│   ├── core/                   # Config loader, logging, shared schemas & error codes
│   ├── classification/         # Dataset, 4 models, train, eval, Grad-CAM/CAM
│   ├── report_gen/             # Prompt builder, LoRA fine-tuning, eval NLG + CheXbert F1
│   ├── edge/                   # Export ONNX/TensorRT, 4-bit quantization, Jetson benchmark
│   ├── pipeline/               # BaseInferenceEngine, MockInferenceEngine, RealEngine
│   └── backend/                # FastAPI app, routers (/health, /ready, /diagnose, /stream), queue guard
├── frontend/                   # UI (React hoặc Streamlit) kết nối SSE backend
├── docker/
│   ├── Dockerfile.pc           # Môi trường phát triển / API test trên PC x86_64
│   ├── Dockerfile.jetson       # Môi trường serving L4T ARM64 cho Jetson Orin Nano Super
│   └── docker-compose.yml      # Chạy đồng bộ Backend (+ Frontend / MLflow nếu chạy trên PC)
├── .github/workflows/          # CI test + CD build ARM64 image
└── tests/                      # Unit tests, API contract tests (chạy với MockEngine)
```
