# Đặc tả Kỹ thuật Hệ thống End-to-End (Technical Specification)

**Tên dự án:** Hệ thống Chẩn đoán Hình ảnh X-Quang Phổi, Sinh Báo cáo Y khoa & Chuẩn hoá Dữ liệu theo Bộ Y tế Việt Nam End-to-End  
**Kiến trúc triển khai (Dual-Mode):**  
- **Training & MLOps (Offline/PC GPU):** PC có GPU rời NVIDIA CUDA + `MLflow` (Tracking & Model Registry).  
- **Primary Serving (PC/Server `x86_64` Docker — Chính):** Đảm bảo sản phẩm bàn giao đầy đủ CLO1/CLO2 + chuẩn Bộ Y tế chạy ổn định, không bị phụ thuộc tiến độ phần cứng biên.  
- **Edge Serving (Jetson Orin Nano Super `ARM64` — Edge-Ready):** **8GB Unified RAM**, 67 TOPS INT8 @ 25W, chạy cùng container image `FastAPI` + Inference Engine (build riêng qua `Dockerfile.jetson`).

---

## 1. Tổng quan Kiến trúc End-to-End

Hệ thống gồm **2 khối lớn tách biệt** (Training offline & Serving production), trong đó khối Serving chạy qua **4 tầng (Stage 0 → Stage 3)** để biến đổi ảnh X-quang đầu vào (`.dcm` / `.png` / `.jpg`) thành kết quả chẩn đoán có giải thích **Grad-CAM** và xuất dữ liệu chuẩn **Bộ Y tế Việt Nam** (**XML4 Quyết định 130/QĐ-BYT** & **HL7 FHIR R4**):

```text
[Offline: Data & Training (PC GPU)]
   IU X-Ray (patient-level split)
      ├─► Nhánh 1 (CLO1): 4 Models (DenseNet121, ResNet50, EfficientNet-B4, ViT) + Grad-CAM/CAM
      └─► Nhánh 2 (Optional): VLM 1B-3B LoRA (InternVL2.5-1B/2B hoặc Qwen2.5-VL-3B)
            │
            ▼ (Export ONNX FP16 + dual-output feature map/attention + 4-bit VLM + MLflow Registry)
[CI/CD Pipeline (GitHub Actions)]
   Unit/API/DICOM/XSD/FHIR Tests ─► Build x86_64 Docker (Primary)
                                 └─► Build ARM64 L4T Docker (Optional Edge Release)
            │
            ▼ (Pull Image & Model Bundle)
[Production Serving: FastAPI Backend (workers=1, Semaphore=1, Bounded Queue)]
   Frontend (React + TypeScript) ◄── HTTP / SSE Streaming ──► FastAPI
      ├─► Stage 0 (Ingestion): DICOM (.dcm) / PNG / JPG
      │      └─► dicom_handler (MONOCHROME1/2, Windowing, Metadata Extraction, PHI De-id)
      ├─► Stage 1 (AI Vision, < 0.5s): Classifier + Grad-CAM / Gradient-Free CAM (max 512x512)
      ├─► Stage 2 (Clinical Report, cờ ENABLE_VLM):
      │      ├─► ENABLE_VLM=true  : VLM 4-bit SSE Token Streamer (+ hủy khi client ngắt kết nối)
      │      └─► ENABLE_VLM=false / timeout: VN Clinical Template Engine fallback
      └─► Stage 3 (MOH Standardization & Human-in-the-Loop):
             ├─► icd10_mapper (Nhãn AI → Tiếng Việt + ICD-10 + Mã DVKT BYT)
             ├─► SQLite nhẹ (aiosqlite): Lưu bản nháp preliminary → Bác sĩ duyệt final
             └─► Dual Exporter:
                    ├─► XML4 (Quyết định 130/QĐ-BYT, validate bằng XSD)
                    └─► HL7 FHIR R4 Bundle (validate bằng fhir.resources)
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
- **Explainable AI (Tương thích ONNX / Edge cho CẢ 4 model):**
  - **Đánh giá offline (PC):** Dùng `Grad-CAM` (PyTorch) để so sánh trực quan cả 4 model trong báo cáo thử nghiệm.
  - **Deploy production (ONNX / forward-only, không cần PyTorch backward pass):**
    - CNN (`DenseNet121`, `ResNet50`, `EfficientNet-B4`): Export ONNX **dual-output** `(logits, last_conv_feature_map)` kèm trọng số tầng phân loại `cam_weights.npy` để tính **gradient-free CAM** trực tiếp lúc suy luận.
    - `ViT`: Export kèm attention weights hoặc patch tokens sau `LayerNorm` cuối (bỏ `[CLS]`) để tính **`Attention Rollout`**.
  - Khi deploy production chỉ nạp **1 model tốt nhất** ở dạng ONNX FP16 / PyTorch gọn nhẹ ($\le 350\text{ MB}$ RAM).

### 2.3 Nhánh 2: Radiology Report Generation (VLM + LoRA — Feature-Flagged)
- **Cờ điều khiển runtime:** `ENABLE_VLM` (`true` / `false`). Khi `ENABLE_VLM=false` (hoặc VLM quá tải/timeout), Backend vẫn hoạt động hoàn chỉnh nhờ `vn_report_template.py` sinh `MO_TA` / `KET_LUAN` tiếng Việt chuẩn từ kết quả Nhánh 1 + ICD-10.
- **Kiến trúc chọn:** VLM gọn nhẹ tách bước với Nhánh 1 (tương thích sẵn runtime 4-bit trên Jetson thay vì tự chế adapter):
  - **Ưu tiên 1:** `InternVL2.5-1B` hoặc `InternVL2.5-2B` (an toàn RAM nhất trên Jetson 8GB).
  - **Ưu tiên 2:** `Qwen2.5-VL-3B` (đối chiếu chất lượng báo cáo vs độ căng RAM).
- **Fine-tuning (Không train từ đầu):** Giữ weights pretrained, dùng **PEFT LoRA** (`r=8` hoặc `16`, `lora_alpha=16/32`) trên PC. Hỗ trợ 2 chế độ prompt: chỉ ảnh X-quang, và **Guided Prompting** (truyền kèm top nhãn dự đoán dương tính từ Nhánh 1 để giảm hallucination).
- **Đầu ra & Ngôn ngữ:** Luôn tách rõ 2 phần `Findings` và `Impression` (tiếng Anh để chấm chuẩn học thuật `CheXbert F1` / `ROUGE-L`). Tại tầng Backend Stage 2/3, nội dung được chuẩn hoá/bản địa hoá sang tiếng Việt (`MO_TA` / `KET_LUAN`) cho hồ sơ Bộ Y tế (hỗ trợ cả prompt song ngữ tùy chọn).

### 2.4 Chỉ số Đánh giá (PC & Jetson)
- **Classification:** `Macro AUC-ROC`, `Per-class AUC-ROC`, `Macro F1`, `PR-AUC`, latency, kích thước model.
- **Report Generation:**
  - Ngôn ngữ (NLG): `BLEU-1..4`, `ROUGE-L`, `METEOR`.
  - Lâm sàng (Clinical Efficacy — bắt buộc): `CheXbert F1` (Precision / Recall / Micro-F1 / Macro-F1).
- **Edge Benchmark trên Jetson (`jtop` / `tegrastats`):** Latency Nhánh 1 + Heatmap (`< 500ms`), VLM `TTFT`, `tokens/s`, tổng latency toàn ca, Peak RAM (`< 5.0–5.5 GB` khi bật VLM, `< 2.5 GB` khi `ENABLE_VLM=false`), so sánh chế độ `15W` và `25W`.

---

## 3. Hợp đồng Giao tiếp AI ↔ Backend (Model Bundle & Python Interface)

Để **đội Backend triển khai song song ngay từ tuần đầu** mà không phải chờ AI train xong model, hai bên thống nhất tách bạch hoàn toàn: **AI Engine chỉ nhận ảnh đã tiền xử lý và trả dự đoán/văn bản thuần; mọi ánh xạ Bộ Y tế (DICOM, ICD-10, XML4, FHIR) nằm ở tầng Backend (`backend/standards/`)**.

### 3.1 Cấu trúc Model Bundle (`artifacts/serving/`)
Backend đọc cấu hình từ biến môi trường `MODEL_BUNDLE_DIR` (mặc định `./artifacts/serving`):

```text
artifacts/serving/
├── manifest.json                  # Version bundle, model names, checksums, ngày export
├── classifier/
│   ├── model.onnx                 # Dual-output: (logits, last_conv_feature_map / attention)
│   ├── cam_weights.npy            # Trọng số tính gradient-free CAM cho CNN
│   ├── labels.json                # Danh sách tên nhãn theo đúng index output
│   ├── thresholds.json            # Ngưỡng phân loại tối ưu theo từng nhãn
│   └── preprocess.json            # input_size (224), mean, std, color_space ("RGB"/"L")
└── vlm/                           # (Tùy chọn khi ENABLE_VLM=true)
    ├── model_4bit/                # Weights đã merge LoRA + lượng tử hóa 4-bit (AWQ/GGUF/MLC)
    ├── generation_config.json     # max_new_tokens, temperature, top_p, stop_tokens
    └── prompt_template.txt        # Template prompt chuẩn (hỗ trợ biến {classifier_hints})
```

### 3.2 Giao diện Python Engine (`backend/pipeline/interface.py`)
Backend chỉ gọi qua interface chuẩn (có sẵn **`MockInferenceEngine`** trả dữ liệu giả lập chuẩn schema cho giai đoạn phát triển Backend):

```python
import threading
from typing import Iterator, Protocol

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
        cancel_event: threading.Event | None = None,
    ) -> Iterator[ReportStreamChunk]: ...
```

- **`cancel_event`:** Cho phép FastAPI dừng ngay vòng lặp sinh token của VLM khi client ngắt kết nối SSE, giải phóng `asyncio.Semaphore(1)` tức thì.
- **Kích thước `heatmap_base64`:** Ảnh heatmap PNG/WebP trả về (hoặc sau khi Backend post-process) luôn được **resize tối đa `512x512`** để tránh phình payload SSE khi ảnh đầu vào là DICOM độ phân giải cao (`2048x2048`+).

---

## 4. Chuẩn hoá Dữ liệu Y tế theo Bộ Y tế (Medical Standards Layer — `backend/standards/`)

Tầng này chịu trách nhiệm chuyển hoá ảnh X-quang và kết quả AI thành dữ liệu chuẩn theo quy định của **Bộ Y tế Việt Nam**, phục vụ liên thông PACS/HIS/EMR và giám định BHYT.

### 4.1 Chuẩn đầu vào DICOM (`.dcm`) & Ẩn danh PHI (`dicom_handler.py`)
- **Hỗ trợ first-class `.dcm`** (bằng `pydicom`, giới hạn `25 MB`) song song với `.png`/`.jpg`/`.jpeg` (`15 MB`).
- **Pipeline xử lý pixel bắt buộc cho DICOM:**
  1. Kiểm tra `PhotometricInterpretation`: nếu là `MONOCHROME1` (nền trắng, xương đen), **đảo ngược mức xám** về `MONOCHROME2` để tránh AI dự đoán sai hoàn toàn.
  2. Áp dụng `RescaleSlope` và `RescaleIntercept` (nếu có).
  3. Áp dụng `WindowCenter` / `WindowWidth` (hoặc fallback cắt ngưỡng percentile `1%–99%`) khi quy đổi từ ảnh `12–16 bit` về `8-bit RGB` trước khi đưa vào `BaseInferenceEngine`.
- **Trích xuất metadata tự động:** `PatientID`, `StudyInstanceUID`, `SeriesInstanceUID`, `SOPInstanceUID`, `Modality`, `ViewPosition` (`PA`/`AP`), `StudyDate`, `InstitutionName` để điền tự động vào `XML4` và `HL7 FHIR R4`.
- **Ẩn danh PHI (`DICOM PS3.15` basic profile):** Xóa/mã hoá các trường định danh cá nhân (họ tên, địa chỉ, số điện thoại, ngày sinh chi tiết...) trước khi ghi log/debug. Giữ mặc định `SAVE_INFERENCE_ARTIFACTS=false` (xử lý hoàn toàn in-memory, không lưu ảnh bệnh nhân gốc xuống đĩa).

### 4.2 Ánh xạ Danh mục Chuẩn: ICD-10 & Mã Dịch vụ Kỹ thuật BYT (`icd10_mapper.py`, `configs/moh_catalog.yaml`)
Mọi nhãn bệnh lý tiếng Anh từ Nhánh 1 được ánh xạ cấu hình hóa qua `configs/moh_catalog.yaml` sang tên tiếng Việt lâm sàng, **mã ICD-10 Bộ Y tế** và **mã dịch vụ kỹ thuật CĐHA mặc định** (Chụp X-quang ngực thẳng):

| Nhãn AI (IU X-Ray / CheXpert) | Tên Tiếng Việt (Chuẩn lâm sàng) | Mã ICD-10 (BYT) | Ghi chú / Ánh xạ |
| :--- | :--- | :--- | :--- |
| `Cardiomegaly` | Tim to / Bóng tim to | `I51.7` | Phì đại / giãn buồng tim |
| `Pleural Effusion` | Tràn dịch màng phổi | `J90` | Không phân loại nơi khác |
| `Pneumonia` | Viêm phổi | `J18.9` | Viêm phổi, không xác định |
| `Atelectasis` | Xẹp phổi | `J98.1` | Xẹp phổi |
| `Pneumothorax` | Tràn khí màng phổi | `J93.9` | Không xác định |
| `Edema` | Phù phổi | `J81` | Phù phổi |
| `Consolidation` | Đông đặc nhu mô phổi | `J18.1` | Viêm phổi thùy / đông đặc |
| `No Finding` | Chưa phát hiện bất thường rõ rệt | `Z00.0` | Khám tổng quát bình thường |

*(Danh mục đầy đủ 14 nhãn CheXpert và mã DVKT CĐHA được lưu trong `configs/moh_catalog.yaml`, dễ dàng cập nhật theo phụ lục danh mục mới của Bộ Y tế mà không phải sửa code).*

### 4.3 Chuẩn hoá Ngôn ngữ & Fallback Template Tiếng Việt (`vn_report_template.py`)
- Duy trì song ngữ minh bạch trong phản hồi API:
  - `findings_en` / `impression_en`: Đầu ra gốc từ VLM (hoặc rỗng nếu tắt VLM), giữ nguyên phục vụ đối chiếu học thuật (`BLEU`, `ROUGE-L`, `CheXbert F1`).
  - `mo_ta_vi` / `ket_luan_vi`: Tiếng Việt chuẩn thuật ngữ CĐHA dùng cho phiếu kết quả, `XML4` và `FHIR`.
- **Fallback xác định (`source: "template_fallback"`):** Khi `ENABLE_VLM=false`, tắt `generate_report`, hoặc VLM bị timeout, `vn_report_template.py` tự động sinh `MO_TA` và `KET_LUAN` tiếng Việt chuẩn từ danh sách nhãn dương tính của Nhánh 1 kèm xác suất và mã ICD-10 tương ứng.

### 4.4 Chuẩn đầu ra 1 — XML Bảng 4 (`XML4`) theo Quyết định 130/QĐ-BYT (`xml130_exporter.py`)
Xuất tệp XML bảng mã `UTF-8` cho dịch vụ cận lâm sàng / CĐHA theo cấu trúc `XML4` của **Quyết định 130/QĐ-BYT**, được kiểm tra tự động bằng schema **`configs/schemas/xml4_130_byt.xsd`** (`lxml` / `xmlschema`) trước khi trả về client:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<DS_CHI_TIET_CLS>
    <CHI_TIET_CLS>
        <MA_LK>2612220001</MA_LK>
        <STT>1</STT>
        <MA_DICH_VU>18.0012.0123</MA_DICH_VU>
        <MA_CHI_SO>XQ_NGUC_THANG</MA_CHI_SO>
        <TEN_CHI_SO>Chụp X-quang ngực thẳng</TEN_CHI_SO>
        <GIA_TRI></GIA_TRI>
        <DON_VI_DO></DON_VI_DO>
        <MO_TA><![CDATA[Bóng tim to (chỉ số tim/ngực tăng). Góc sườn hoành hai bên mờ nhẹ, nghi tràn dịch màng phổi mức độ ít. (Gợi ý AI - cần bác sĩ xác nhận)]]></MO_TA>
        <KET_LUAN><![CDATA[1. Tim to (I51.7). 2. Theo dõi tràn dịch màng phổi (J90).]]></KET_LUAN>
        <NGAY_KQ>202612221415</NGAY_KQ>
        <MA_BS_DOC_KQ>012345/BYT-CCHN</MA_BS_DOC_KQ>
        <DU_PHONG></DU_PHONG>
    </CHI_TIET_CLS>
</DS_CHI_TIET_CLS>
```

### 4.5 Chuẩn đầu ra 2 — HL7 FHIR R4 Bundle (`fhir_exporter.py`)
Sử dụng thư viện **`fhir.resources`** (xây dựng gốc trên **Pydantic v2**, tương thích trực tiếp với FastAPI) để tạo và validate `Bundle` chuẩn **HL7 FHIR R4** (`application/fhir+json`) gồm 3 nhóm resource liên kết nhau:
1. **`ImagingStudy`:** Ghi nhận DICOM `StudyInstanceUID`, `Modality` (`CR`/`DX`), `ViewPosition`, thời điểm chụp (`started`).
2. **`Observation`** *(1 resource cho mỗi nhãn bệnh lý)*: Ghi nhận xác suất (`valueQuantity`), ngưỡng phân loại, kết luận dương/âm tính (`interpretation`) và mã ICD-10 (`code.coding`).
3. **`DiagnosticReport`:**
   - `status`: `"preliminary"` (AI mới sinh) → `"final"` (bác sĩ đã duyệt/ký) → `"amended"` (chỉnh sửa sau khi chốt).
   - `code`: Mã LOINC `36643-5` (Chest X-ray 2 views / PA) kết hợp mã dịch vụ kỹ thuật BYT.
   - `conclusion`: Nội dung `ket_luan_vi`.
   - `conclusionCode`: Danh sách `CodeableConcept` mã **ICD-10**.
   - `result`: Tham chiếu tới danh sách `Observation`.
   - `imagingStudy`: Tham chiếu tới `ImagingStudy`.

### 4.6 Quy trình Xác nhận Bác sĩ (Human-in-the-Loop) & Lưu trữ Nhẹ (`backend/storage/`)
- **Nguyên tắc an toàn y tế:** Mọi kết quả do AI tạo ra đều mặc định mang trạng thái **`preliminary`** (bản nháp gợi ý).
- **Duyệt kết quả:** Bác sĩ xem ảnh X-quang + heatmap Grad-CAM, chỉnh sửa (nếu cần) `mo_ta_vi`, `ket_luan_vi`, danh sách `icd10_codes`, nhập `ma_bs_doc_kq`, rồi chốt **`final`** (hoặc **`amended`** nếu chỉnh sửa lại sau khi đã chốt).
- **Lưu trữ siêu nhẹ:** Dùng **SQLite + `aiosqlite`** (`~15–20 MB` RAM) chỉ để lưu metadata ca chụp (đã ẩn danh tùy chọn), kết quả phân loại, văn bản báo cáo, mã ICD-10, trạng thái duyệt và lịch sử chỉnh sửa (audit trail) — **tuyệt đối không lưu ảnh X-quang gốc xuống đĩa khi `SAVE_INFERENCE_ARTIFACTS=false`**.
- **Ràng buộc pháp lý khi xuất `XML4`:** Endpoint xuất `xml130` yêu cầu phiếu đã ở trạng thái `final` và có `ma_bs_doc_kq`. Để phục vụ demo/xem trước, hỗ trợ query param `?allow_preliminary=true` (kèm HTTP header cảnh báo `X-Report-Status: preliminary`).

---

## 5. Đặc tả Backend API & Serving

### 5.1 Tech Stack & Quy tắc Vận hành
- **Framework & Core:** `FastAPI` + `Uvicorn` + `Pydantic v2`.
- **Medical Standards & Storage:** `pydicom`, `lxml` / `xmlschema`, `fhir.resources`, `aiosqlite`.
- **Cấu hình bắt buộc cho Serving:**
  - Chạy **đúng 1 worker process (`--workers 1`)**: không spawn nhiều worker uvicorn để tránh nạp lặp model gây tràn RAM (đặc biệt trên Jetson 8GB Unified RAM).
  - **Concurrency Guard (`asyncio.Semaphore(1)` + Bounded Queue):** Tại một thời điểm Engine chỉ xử lý tuần tự **1 ca X-quang** (`max_queue_size` cấu hình được, gợi ý `3`). Nếu hàng đợi đầy, trả HTTP `429` hoặc `503` kèm header `Retry-After`.
  - **SSE Disconnect Cancellation:** Vòng lặp stream luôn kiểm tra `await request.is_disconnected()` và kích hoạt `cancel_event.set()` để hủy suy luận VLM ngay khi client đóng kết nối, trả lại GPU/Semaphore.
  - **Lifecycle Warm-up (`lifespan`):** Khởi tạo SQLite schema, nạp `moh_catalog.yaml` + XSD, warm-up Classifier (và VLM nếu `ENABLE_VLM=true`); `/ready` chỉ trả `200 OK` sau khi các thành phần bắt buộc sẵn sàng.

### 5.2 Danh sách Endpoints (`Prefix: /api/v1`)

#### 1) Health & Readiness
- `GET /health` -> `200 OK`: Liveness check (`{"status": "alive", "uptime_s": ...}`).
- `GET /ready` -> `200 OK` hoặc `503 Service Unavailable`: Trả trạng thái chi tiết:
  ```json
  {
    "status": "ready",
    "classifier_ready": true,
    "vlm_enabled": true,
    "vlm_ready": true,
    "db_ready": true,
    "queue_depth": 0,
    "device": "cuda:0",
    "ram_used_mb": 3420
  }
  ```

#### 2) Thông tin Model & Danh mục Bộ Y tế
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
      "enabled": true,
      "model_name": "InternVL2.5-1B-LoRA-4bit",
      "runtime": "mlc-llm",
      "max_new_tokens": 256
    }
  }
  ```
- `GET /api/v1/catalog/icd10` -> `200 OK`: Trả toàn bộ bảng ánh xạ nhãn AI ↔ tên tiếng Việt ↔ mã **ICD-10 BYT** và danh sách **mã dịch vụ kỹ thuật CĐHA** để Frontend hiển thị khi bác sĩ duyệt phiếu.

#### 3) Chẩn đoán Đầy đủ (Non-streaming)
- `POST /api/v1/diagnose`
- **Request (`multipart/form-data`):**
  - `file` *(bắt buộc)*: Ảnh X-quang `.dcm` (tối đa `25 MB`) hoặc `.png`, `.jpg`, `.jpeg` (tối đa `15 MB`).
  - `ma_lk` *(string, optional)*: Mã lượt khám liên thông BHYT.
  - `patient_id` *(string, optional)*: Mã bệnh nhân (tự động lấy từ DICOM nếu bỏ trống).
  - `ma_dich_vu` *(string, optional)*: Mã dịch vụ kỹ thuật CĐHA (mặc định lấy từ `moh_catalog.yaml`).
  - `include_heatmap` *(bool, default `true`)*
  - `generate_report` *(bool, default `true`)*
  - `use_guided_prompt` *(bool, default `true`)*
  - `include_fhir` *(bool, default `false`)*: Nhúng kèm `fhir_bundle` ngay trong response nếu cần.
- **Response (`200 OK`):**
  ```json
  {
    "request_id": "req_8f3a21c0",
    "report_id": "rpt_261222_0001",
    "status": "preliminary",
    "dicom_metadata": {
      "is_dicom": true,
      "study_instance_uid": "1.2.840.113619.2.55.3...",
      "modality": "CR",
      "view_position": "PA",
      "photometric_interpretation": "MONOCHROME2",
      "study_date": "20261222"
    },
    "classification": {
      "predictions": [
        {
          "label": "Cardiomegaly",
          "label_vi": "Tim to / Bóng tim to",
          "icd10_code": "I51.7",
          "probability": 0.87,
          "threshold": 0.45,
          "positive": true
        },
        {
          "label": "Pleural Effusion",
          "label_vi": "Tràn dịch màng phổi",
          "icd10_code": "J90",
          "probability": 0.74,
          "threshold": 0.50,
          "positive": true
        }
      ],
      "heatmap_base64": "data:image/png;base64,...",
      "latency_ms": 145.2
    },
    "report": {
      "findings_en": "The cardiac silhouette is enlarged...",
      "impression_en": "1. Cardiomegaly. 2. Bilateral pleural effusions.",
      "mo_ta_vi": "Bóng tim to. Góc sườn hoành hai bên mờ nhẹ, nghi tràn dịch màng phổi.",
      "ket_luan_vi": "1. Tim to (I51.7). 2. Theo dõi tràn dịch màng phổi (J90).",
      "source": "vlm",
      "ttft_ms": 380.5,
      "latency_ms": 4210.0
    },
    "export_urls": {
      "xml130": "/api/v1/reports/rpt_261222_0001/export?format=xml130",
      "fhir_json": "/api/v1/reports/rpt_261222_0001/export?format=fhir_json"
    },
    "fhir_bundle": null,
    "total_latency_ms": 4360.8,
    "model_bundle_version": "v1.0.0"
  }
  ```

#### 4) Chẩn đoán Streaming (`Server-Sent Events - SSE` — Khuyến nghị cho UI)
- `POST /api/v1/diagnose/stream`
- **Request:** Giống `/api/v1/diagnose`.
- **Response (`Content-Type: text/event-stream`):** Trả tuần tự để UI hiển thị nhãn bệnh + ICD-10 + Grad-CAM dưới `0.5s`, sau đó stream văn bản báo cáo:
  1. `event: metadata` -> `{"request_id", "report_id", "status": "preliminary", "dicom_metadata"}`.
  2. `event: classification` -> `{"predictions": [...], "heatmap_base64", "latency_ms"}`.
  3. `event: report_token` *(nhiều lần nếu `ENABLE_VLM=true`)* -> `{"token": "The ", "section": "findings"}`.
  4. `event: report_complete` -> Payload đầy đủ `report` (`findings_en`, `impression_en`, `mo_ta_vi`, `ket_luan_vi`, `source`, `ttft_ms`, `latency_ms`), `export_urls`, và `total_latency_ms`.
  5. `event: error` *(nếu lỗi giữa chừng)* -> `{"code": "INFERENCE_TIMEOUT", "message": "..."}`.

#### 5) Quản lý Phiếu, Duyệt Bác sĩ & Xuất Chuẩn Bộ Y tế
- `GET /api/v1/reports` -> `200 OK`: Danh sách phiếu chẩn đoán (hỗ trợ phân trang, lọc theo `status`, `ma_lk`, `patient_id`).
- `GET /api/v1/reports/{report_id}` -> `200 OK`: Chi tiết một phiếu (kết quả phân loại, `mo_ta_vi`, `ket_luan_vi`, `icd10_codes`, lịch sử duyệt).
- `PATCH /api/v1/reports/{report_id}/review` -> `200 OK`: Bác sĩ chỉnh sửa và ký xác nhận:
  ```json
  {
    "mo_ta_vi": "Bóng tim to. Mờ nhẹ góc sườn hoành phải.",
    "ket_luan_vi": "Tim to (I51.7). Theo dõi tràn dịch màng phổi phải (J90).",
    "icd10_codes": ["I51.7", "J90"],
    "ma_bs_doc_kq": "012345/BYT-CCHN",
    "status": "final"
  }
  ```
- `GET /api/v1/reports/{report_id}/export?format=xml130|fhir_json&allow_preliminary=false` -> `200 OK`:
  - `format=xml130`: Trả `Content-Type: application/xml; charset=utf-8` đã validate bằng `xml4_130_byt.xsd`. Nếu chưa `final` và `allow_preliminary=false` -> trả HTTP `409` (`REPORT_NOT_FINALIZED`). Nếu `allow_preliminary=true` -> kèm header `X-Report-Status: preliminary`.
  - `format=fhir_json`: Trả `Content-Type: application/fhir+json` là `HL7 FHIR R4 Bundle` đã validate bằng `fhir.resources`.

### 5.3 Quy chuẩn Validation, Error Handling & Bảo mật Cơ bản
- **Validate ảnh đầu vào:** Kiểm tra MIME + magic bytes + decode thành công (`.dcm` qua `pydicom`, `.png`/`.jpg` qua Pillow/OpenCV) trước khi đẩy vào hàng đợi GPU; từ chối ảnh hỏng/quá kích thước với HTTP `400`/`413`/`422`.
- **Mã lỗi thống nhất:**
  ```json
  {
    "error": {
      "code": "REPORT_NOT_FINALIZED",
      "message": "Report must be reviewed and finalized by a physician before exporting XML4.",
      "request_id": "req_8f3a21c0"
    }
  }
  ```
  Các mã lỗi chuẩn: `INVALID_IMAGE_FORMAT`, `INVALID_DICOM_FILE`, `IMAGE_TOO_LARGE`, `QUEUE_FULL` (`429`/`503`), `MODEL_NOT_READY` (`503`), `INFERENCE_TIMEOUT` (`504`), `REPORT_NOT_FOUND` (`404`), `REPORT_NOT_FINALIZED` (`409`), `SCHEMA_VALIDATION_FAILED` (`500`), `INTERNAL_ERROR` (`500`).
- **Quyền riêng tư dữ liệu y tế:** Không lưu trữ ảnh X-quang của bệnh nhân xuống ổ cứng lâu dài ở chế độ mặc định (`SAVE_INFERENCE_ARTIFACTS=false`); ẩn danh PHI trước khi ghi log theo `DICOM PS3.15`.

---

## 6. Giao diện Web, MLOps & CI/CD End-to-End

### 6.1 Frontend (`React` + `TypeScript`)
- **Tech Stack:**
  - `React 18+` + `TypeScript` (strict mode) + `Vite`.
  - UI & Styling: `Tailwind CSS` (hoặc `shadcn/ui` / `Ant Design`).
  - API & State: `TanStack Query` (hoặc `fetch` + typed client đồng bộ schema OpenAPI từ FastAPI).
  - SSE `POST` Streaming: `fetch` `ReadableStream` parser (hoặc `@microsoft/fetch-event-source`) để gọi `POST /api/v1/diagnose/stream`.
  - Image Viewer: HTML5 `<canvas>` overlay cho ảnh X-quang gốc + lớp `heatmap_base64` (kèm slider chỉnh opacity).
- **Bố cục màn hình chính:**
  - **Cột trái:** Upload ảnh X-quang (`.dcm` / `.png` / `.jpg`) + trường nhập nhanh `MA_LK` / `MA_DICH_VU` + slider chỉnh độ mờ (opacity) đè lớp `heatmap_base64` lên ảnh gốc.
  - **Cột phải trên:** Bảng xác suất các bệnh lý (highlight nhãn vượt `threshold`) kèm **tên tiếng Việt và mã ICD-10**.
  - **Cột phải giữa:** Khung văn bản stream trực tiếp `Findings`/`Impression` (nếu bật VLM) + **panel Duyệt Bác sĩ** cho phép chỉnh sửa `MO_TA` / `KET_LUAN` tiếng Việt, chọn mã ICD-10, nhập `MA_BS_DOC_KQ` và bấm **Ký xác nhận (`final`)**.
  - **Cột phải dưới:** Nút 1-click **Xuất XML4 (QĐ 130/QĐ-BYT)**, **Xuất HL7 FHIR R4 (JSON)** và xuất PDF/JSON + cảnh báo miễn trừ trách nhiệm y khoa (*"AI-assisted screening only, not a replacement for radiologist diagnosis"*).

### 6.2 MLOps & CI/CD (CLO2)
- **Tracking & Registry (`MLflow`):**
  - Log toàn bộ params, metrics (`AUC-ROC`, `ROUGE-L`, `CheXbert F1`), confusion matrix và `artifacts/serving/` sau mỗi lần train trên PC.
  - Gắn tag `production-jetson` / `production` cho bundle đạt chuẩn để bước đóng gói tự động lấy đúng version.
- **CI/CD (`GitHub Actions`):**
  - **PR / Push CI:**
    - **Backend & AI:** Chạy `ruff` + `pytest`:
      - Unit test data split (0% rò rỉ bệnh nhân).
      - API contract test với `MockInferenceEngine` (gồm cả test hủy SSE & queue limit).
      - **Test chuẩn Bộ Y tế:** Parse file DICOM giả lập (bao gồm `MONOCHROME1` trong `tests/fixtures/`), validate **XML4** bằng `configs/schemas/xml4_130_byt.xsd`, và validate **HL7 FHIR R4 Bundle** bằng `fhir.resources`.
    - **Frontend:** Chạy `npm ci` → `tsc --noEmit` → `npm run build` để đảm bảo không lỗi type và build sản phẩm sạch.
  - **Release CD:**
    - **Primary target (`x86_64`):** Build `docker/Dockerfile.pc` → push GHCR/Docker Hub → smoke test `/ready` & `/api/v1/diagnose`.
    - **Optional Edge target (`ARM64`):** Khi tạo tag `edge-*`, build `docker/Dockerfile.jetson` (base `nvcr.io/nvidia/l4t-jetpack` / `dustynv/l4t-pytorch`) → push registry → deploy lên Jetson (Self-Hosted Runner hoặc `Watchtower`) và chạy smoke test `/ready`.

---

## 7. Ngân sách Tài nguyên & Cấu trúc Repo End-to-End

### 7.1 Ngân sách RAM trên Jetson Orin Nano Super (8GB Unified RAM)
*Khuyến nghị chạy chế độ headless (`multi-user.target`) khi phục vụ chính thức để có ~6.2–6.5 GB RAM trống:*
- OS + CUDA/Runtime + `FastAPI` (`workers=1`): `~1.6 – 2.2 GB`
- Tầng Chuẩn hoá Bộ Y tế & Lưu trữ (`pydicom` + `lxml` + `fhir.resources` + `SQLite`): `~0.03 – 0.05 GB` (`30–50 MB`)
- Nhánh 1 (`Classifier ONNX + dual-output CAM`): `~0.15 – 0.35 GB`
- Nhánh 2 (`VLM 4-bit + KV Cache`, khi `ENABLE_VLM=true`): `~1.6 – 2.8 GB`
- Buffer an toàn tránh OOM: `>= 1.0 GB`
- **Mục tiêu Peak RAM toàn hệ thống:**
  - Chế độ đầy đủ (`ENABLE_VLM=true`): **$< 5.5\text{ GB}$**
  - Chế độ rút gọn (`ENABLE_VLM=false`): **$< 2.5\text{ GB}$**

### 7.2 Cấu trúc Thư mục Repo Chuẩn
```text
├── configs/
│   ├── moh_catalog.yaml        # Ánh xạ nhãn AI ↔ Tiếng Việt ↔ ICD-10 ↔ Mã DVKT BYT
│   ├── schemas/
│   │   └── xml4_130_byt.xsd    # XSD schema kiểm tra chuẩn XML4 (Quyết định 130/QĐ-BYT)
│   └── ...                     # YAML configs cho train, eval, serving, jetson limits
├── data/                       # Scripts tải/tiền xử lý IU X-Ray, chia split theo patient_id
├── docs/
│   ├── spec.md                 # Đặc tả kỹ thuật End-to-End (file này)
│   └── plan.md                 # Kế hoạch triển khai song song AI + Backend + Edge
├── artifacts/                  # Thư mục local chứa model bundle (gitignore weights nặng)
├── backend/                    # Backend Track (FastAPI + Chuẩn Bộ Y tế + AI Engine Adapter)
│   ├── main.py                 # Entrypoint: uvicorn backend.main:app --workers 1
│   ├── app.py                  # FastAPI app factory, lifespan, CORS, middleware
│   ├── concurrency.py          # Semaphore(1) + bounded queue guard
│   ├── service.py              # Stage 0 → 3 orchestration & SSE streaming
│   ├── routers/                # /health, /ready, /models, /catalog/icd10, /diagnose, /reports, /export
│   ├── core/                   # Config loader, logging, shared schemas & error codes
│   ├── pipeline/               # BaseInferenceEngine, MockEngine, RealONNXEngine, VLM runner, bundle validator
│   ├── standards/              # Lớp chuẩn hoá dữ liệu Bộ Y tế
│   │   ├── dicom_handler.py    # Đọc .dcm (pydicom), MONOCHROME1/2, windowing, metadata, de-id
│   │   ├── icd10_mapper.py     # Map nhãn AI → tên tiếng Việt + mã ICD-10 + mã DVKT BYT
│   │   ├── vn_report_template.py # Fallback sinh MO_TA / KET_LUAN tiếng Việt khi tắt/lỗi VLM
│   │   ├── xml130_exporter.py  # Xuất XML4 (QĐ 130/QĐ-BYT) + validate XSD
│   │   └── fhir_exporter.py    # Xuất HL7 FHIR R4 Bundle (fhir.resources)
│   └── storage/                # ReportStoreProtocol & SQLite nhẹ (aiosqlite): lưu phiếu, duyệt & audit log
├── frontend/                   # UI (React + TypeScript + Vite): DICOM upload, Grad-CAM, duyệt BS, xuất XML4/FHIR
├── ai/                         # AI Track (Offline Training & Edge Optimization)
│   ├── classification/         # Dataset, 4 models, train, eval, Grad-CAM/CAM
│   ├── report_gen/             # Prompt builder, LoRA fine-tuning, eval NLG + CheXbert F1
│   └── edge/                   # Export ONNX/TensorRT, 4-bit quantization, Jetson benchmark
├── docker/
│   ├── Dockerfile.pc           # Primary x86_64 Docker (phát triển, CI & sản phẩm bàn giao chính)
│   ├── Dockerfile.jetson       # Optional ARM64 L4T Docker cho Jetson Orin Nano Super
│   └── docker-compose.yml      # Chạy đồng bộ Backend (+ Frontend / MLflow)
├── .github/workflows/          # CI tests (kèm DICOM/XSD/FHIR) + CD build x86_64 / ARM64
└── tests/
    ├── fixtures/               # File DICOM giả lập (gồm cả MONOCHROME1) phục vụ CI
    └── ...                     # Unit tests, API contract tests, XSD/FHIR validation tests
```
