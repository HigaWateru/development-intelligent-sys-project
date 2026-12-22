export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatAuditActionLabel(action: string): string {
  switch (action) {
    case "ai_generated":
      return "Hệ thống AI sinh bản nháp";
    case "doctor_review_final":
      return "Bác sĩ ký xác nhận (Final)";
    case "doctor_review_amended":
      return "Bác sĩ hiệu chỉnh (Amended)";
    case "exported_xml130":
      return "Xuất XML4 (QĐ 130/QĐ-BYT)";
    case "exported_fhir_json":
      return "Xuất HL7 FHIR R4 Bundle";
    default:
      return action;
  }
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
