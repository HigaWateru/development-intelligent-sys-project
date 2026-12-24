export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatAuditActionLabel(action: string): string {
  switch (action) {
    case "ai_generated":
      return "Hệ thống AI tạo bản nháp";
    case "doctor_review_final":
      return "Bác sĩ ký xác nhận";
    case "doctor_review_amended":
      return "Bác sĩ hiệu chỉnh kết quả";
    case "exported_xml130":
      return "Xuất hồ sơ XML (QĐ 130/QĐ-BYT)";
    case "exported_fhir_json":
      return "Xuất hồ sơ liên thông (FHIR)";
    default:
      return action;
  }
}

export function formatReportMultiline(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";

  const splitSingleLine = (line: string): string[] => {
    let normalized = line.trim();
    if (!normalized) return [];

    // Separate intro header or completed clause before an inline bullet item ("- ...")
    normalized = normalized.replace(/([:.)!?\]])\s+(-\s+)/g, "$1\n$2");
    // Separate inline numbered points ("1. ... 2. ...") onto new lines
    normalized = normalized.replace(/([.!?])\s+(\d+\.\s+)/g, "$1\n$2");
    // Separate trailing AI disclaimer note onto its own line
    normalized = normalized.replace(/\s+(\(Bản nháp gợi ý từ AI[^)]*\))/g, "\n$1");
    // If no explicit bullets/numbers broke it further, split clear sentences onto separate lines
    return normalized
      .split("\n")
      .flatMap((segment) => {
        const seg = segment.trim();
        if (!seg) return [];
        if (/^(-\s|\d+\.\s|\()/.test(seg)) return [seg];
        return seg
          .split(/(?<=[.!?])\s+(?=[A-ZÀ-Ỹ])/u)
          .map((s) => s.trim())
          .filter(Boolean);
      });
  };

  return trimmed
    .split(/\r?\n/)
    .flatMap(splitSingleLine)
    .join("\n");
}

export function downloadBlobFile(
  content: string,
  contentType: string,
  filename: string
): void {
  const blob = new Blob([content], { type: contentType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
