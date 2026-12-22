import type { ApiErrorEnvelope } from "../types";

export const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");

export function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly requestId?: string;
  readonly retryAfterSeconds?: number;
  readonly rawMessage: string;

  constructor(params: {
    code: string;
    status: number;
    message: string;
    rawMessage: string;
    requestId?: string;
    retryAfterSeconds?: number;
  }) {
    super(params.message);
    this.name = "ApiError";
    this.code = params.code;
    this.status = params.status;
    this.requestId = params.requestId;
    this.retryAfterSeconds = params.retryAfterSeconds;
    this.rawMessage = params.rawMessage;
  }
}

export function formatVietnameseError(
  code: string,
  fallbackMessage: string,
  retryAfterSeconds?: number
): string {
  switch (code) {
    case "INVALID_IMAGE_FORMAT":
      return "Định dạng tệp không hợp lệ. Vui lòng chọn ảnh X-quang chuẩn DICOM (.dcm), PNG hoặc JPG/JPEG.";
    case "INVALID_DICOM_FILE":
      return "Tệp DICOM (.dcm) bị lỗi hoặc không thể giải mã dữ liệu pixel. Vui lòng kiểm tra lại tệp nguồn từ PACS.";
    case "IMAGE_TOO_LARGE":
      return "Dung lượng tệp vượt quá giới hạn cho phép (tối đa 25 MB cho DICOM, 15 MB cho PNG/JPG).";
    case "QUEUE_FULL": {
      const wait = retryAfterSeconds && retryAfterSeconds > 0 ? retryAfterSeconds : 2;
      return `Hệ thống AI đang bận xử lý ca trước (hàng đợi đầy). Vui lòng thử lại sau khoảng ${wait} giây.`;
    }
    case "MODEL_NOT_READY":
      return "Mô hình AI chưa sẵn sàng trên máy chủ. Vui lòng kiểm tra trạng thái hệ thống ở thanh trên cùng.";
    case "INFERENCE_TIMEOUT":
      return "Quá thời gian suy luận AI (timeout). Nếu đã có kết quả phân loại, hệ thống sẽ tự chuyển sang báo cáo mẫu tiếng Việt.";
    case "REPORT_NOT_FOUND":
      return "Không tìm thấy phiếu chẩn đoán này trong cơ sở dữ liệu.";
    case "REPORT_NOT_FINALIZED":
      return "Phiếu đang ở trạng thái bản nháp (preliminary) hoặc thiếu mã bác sĩ đọc kết quả (MA_BS_DOC_KQ). Vui lòng ký xác nhận (Final) trước khi xuất XML4 chính thức.";
    case "SCHEMA_VALIDATION_FAILED":
      return `Dữ liệu XML4 không vượt qua kiểm tra XSD Quyết định 130/QĐ-BYT: ${fallbackMessage}`;
    case "INTERNAL_ERROR":
      return "Lỗi nội bộ máy chủ. Vui lòng thử lại hoặc liên hệ quản trị hệ thống.";
    default:
      return fallbackMessage || "Đã xảy ra lỗi không xác định khi kết nối máy chủ.";
  }
}

export async function parseApiError(res: Response): Promise<ApiError> {
  const retryHeader = res.headers.get("Retry-After");
  const retryParsed = retryHeader ? Number.parseInt(retryHeader, 10) : NaN;
  const retryAfterSeconds = Number.isFinite(retryParsed) && retryParsed > 0 ? retryParsed : undefined;

  let code = `HTTP_${res.status}`;
  let rawMessage = res.statusText || `HTTP ${res.status}`;
  let requestId: string | undefined;

  try {
    const body = (await res.json()) as Partial<ApiErrorEnvelope>;
    if (body?.error?.code) {
      code = body.error.code;
      rawMessage = body.error.message || rawMessage;
      requestId = body.error.request_id;
    }
  } catch {
    // Response is not JSON; keep fallback status info
  }

  return new ApiError({
    code,
    status: res.status,
    requestId,
    retryAfterSeconds,
    rawMessage,
    message: formatVietnameseError(code, rawMessage, retryAfterSeconds),
  });
}

export function parseFilenameFromDisposition(
  header: string | null,
  fallback: string
): string {
  if (!header) return fallback;
  const utf8Match = header.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      return utf8Match[1].trim();
    }
  }
  const simpleMatch = header.match(/filename="?([^";]+)"?/i);
  return simpleMatch?.[1]?.trim() || fallback;
}
