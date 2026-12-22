import { useMemo, useState } from "react";
import { AlertTriangle, Check, Copy, Download, X } from "lucide-react";

interface ExportPreviewModalProps {
  title: string;
  format: "xml130" | "fhir_json";
  content: string;
  filename: string;
  contentType: string;
  statusHeader: string;
  onClose: () => void;
  onDownloaded?: (filename: string) => void;
}

function renderXmlHighlighted(xml: string) {
  const lines = xml.split("\n");
  return lines.map((line, i) => {
    const tokens = line.split(/(<\/?[a-zA-Z0-9_:-]+(?:\s+[^>]*)?\/?>)/g);
    return (
      <div key={i} className="leading-relaxed">
        <span className="mr-4 inline-block w-7 select-none text-right text-[#56635A]">
          {i + 1}
        </span>
        {tokens.map((tok, idx) => {
          if (tok.startsWith("<?")) {
            return (
              <span key={idx} className="text-[#8E9B91]">
                {tok}
              </span>
            );
          }
          if (tok.startsWith("<")) {
            return (
              <span key={idx} className="text-[#A8CFA3]">
                {tok}
              </span>
            );
          }
          return (
            <span key={idx} className="text-[#F1DFC0]">
              {tok}
            </span>
          );
        })}
      </div>
    );
  });
}

function renderJsonHighlighted(jsonText: string) {
  const lines = jsonText.split("\n");
  return lines.map((line, i) => {
    const keyMatch = line.match(/^(\s*)("[^"]+")(\s*:\s*)(.*)$/);
    if (!keyMatch) {
      return (
        <div key={i} className="leading-relaxed">
          <span className="mr-4 inline-block w-7 select-none text-right text-[#56635A]">
            {i + 1}
          </span>
          <span className="text-[#C7D0C9]">{line}</span>
        </div>
      );
    }

    const [, indent, key, colon, value] = keyMatch;
    const trimmedVal = value.trim();
    let valClass = "text-[#F1DFC0]";
    if (trimmedVal.startsWith("true") || trimmedVal.startsWith("false")) {
      valClass = "text-[#B8D4B2]";
    } else if (trimmedVal.startsWith("null")) {
      valClass = "text-[#8E9B91]";
    } else if (/^-?\d/.test(trimmedVal)) {
      valClass = "text-[#94C9A9]";
    } else if (trimmedVal.startsWith("{") || trimmedVal.startsWith("[")) {
      valClass = "text-[#C7D0C9]";
    }

    return (
      <div key={i} className="leading-relaxed">
        <span className="mr-4 inline-block w-7 select-none text-right text-[#56635A]">
          {i + 1}
        </span>
        <span>{indent}</span>
        <span className="text-[#B5D6C7]">{key}</span>
        <span className="text-[#8E9B91]">{colon}</span>
        <span className={valClass}>{value}</span>
      </div>
    );
  });
}

export function ExportPreviewModal({
  title,
  format,
  content,
  filename,
  contentType,
  statusHeader,
  onClose,
  onDownloaded,
}: ExportPreviewModalProps) {
  const [copied, setCopied] = useState(false);

  const rendered = useMemo(() => {
    if (format === "xml130") return renderXmlHighlighted(content);
    return renderJsonHighlighted(content);
  }, [format, content]);

  const handleCopy = () => {
    void navigator.clipboard.writeText(content);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    const blob = new Blob([content], { type: contentType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    onDownloaded?.(filename);
  };

  const isPreliminary = statusHeader === "preliminary";

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#111513]/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-[26px] border border-[#E1E5DD] bg-white shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAEDE7] px-5 py-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-[#181C19]">{title}</h3>
              <span
                className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase ring-1 ${
                  isPreliminary
                    ? "bg-[#FBF3E2] text-[#8C5811] ring-[#EBD3A4]"
                    : "bg-[#E3F0E7] text-[#1E5337] ring-[#C2DFCC]"
                }`}
              >
                X-Report-Status: {statusHeader}
              </span>
            </div>
            <p className="mt-0.5 font-mono text-[11px] text-[#667068]">{filename}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F2F4F0] text-[#4C564F] transition hover:bg-[#E5E8E2] hover:text-[#181C19]"
            aria-label="Đóng cửa sổ xem trước"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Warning banner when previewing preliminary */}
        {isPreliminary && (
          <div className="flex items-start gap-2 border-b border-[#EBD3A4] bg-[#FAF4E8] px-5 py-2.5 text-xs text-[#6E4B14]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#A8711D]" />
            <p>
              <strong>Cảnh báo bản nháp (Demo):</strong> Tệp này được xuất với{" "}
              <code className="font-mono font-semibold">allow_preliminary=true</code> khi phiếu chưa
              được bác sĩ ký xác nhận. <strong>Không sử dụng để gửi liên thông BHYT chính thức</strong>.
            </p>
          </div>
        )}

        {/* Code Body */}
        <pre className="pacs-scroll flex-1 overflow-auto bg-[#111513] p-4 font-mono text-xs text-[#EEF1ED]">
          {rendered}
        </pre>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#EAEDE7] bg-[#F6F7F4] px-5 py-3">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#DDE2D9] bg-white px-4 py-2 text-xs font-semibold text-[#2A312C] transition hover:bg-[#E5E8E2]"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#255C3F]" />
                Đã sao chép
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                Sao chép nội dung
              </>
            )}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#181C19] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#2B322D]"
          >
            <Download className="h-3.5 w-3.5" />
            Tải xuống {filename}
          </button>
        </div>
      </div>
    </div>
  );
}
