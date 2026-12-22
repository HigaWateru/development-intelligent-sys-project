import { AlertTriangle, Code2, FileCode2, FileJson, Printer } from "lucide-react";
import type { ReportStatus } from "../../types";

interface ExportActionsBarProps {
  reportId: string | null;
  status: ReportStatus;
  isExporting: boolean;
  xmlConflictMsg: string | null;
  onExport: (
    format: "xml130" | "fhir_json",
    previewOnly: boolean,
    allowPreliminary: boolean
  ) => void;
}

export function ExportActionsBar({
  reportId,
  status,
  isExporting,
  xmlConflictMsg,
  onExport,
}: ExportActionsBarProps) {
  return (
    <div className="space-y-2.5 border-t border-[#EAEDE7] pt-3.5">
      <span className="block text-[11px] font-bold uppercase tracking-wider text-[#5E6860]">
        Xuất dữ liệu chuẩn Bộ Y tế &amp; In phiếu kết quả
      </span>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!reportId || isExporting}
          onClick={() => onExport("xml130", true, false)}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#181C19] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#2B322D] disabled:cursor-not-allowed disabled:bg-[#C6CCC3] disabled:text-[#5F6761]"
        >
          <FileCode2 className="h-3.5 w-3.5" />
          Xem trước / Tải XML4
        </button>

        {status !== "preliminary" && (
          <button
            type="button"
            disabled={!reportId || isExporting}
            onClick={() => onExport("xml130", false, false)}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#DDE2D9] bg-white px-3.5 py-2 text-xs font-semibold text-[#2A312C] transition hover:bg-[#F2F4F0] disabled:opacity-40"
          >
            <Code2 className="h-3.5 w-3.5 text-[#2D6A4F]" />
            Tải XML4 (.xml)
          </button>
        )}

        {status === "preliminary" && (
          <button
            type="button"
            disabled={!reportId || isExporting}
            onClick={() => onExport("xml130", true, true)}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition disabled:opacity-40 ${
              xmlConflictMsg
                ? "bg-[#C48224] text-white ring-2 ring-[#EBD3A4] hover:bg-[#A66D1B]"
                : "border border-[#EBD3A4] bg-[#FBF3E2] text-[#8C5811] hover:bg-[#F5E8CB]"
            }`}
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            Xem trước bản nháp (Demo)
          </button>
        )}

        <button
          type="button"
          disabled={!reportId || isExporting}
          onClick={() => onExport("fhir_json", true, status === "preliminary")}
          className="inline-flex items-center gap-1.5 rounded-full border border-[#C2D8B8] bg-[#DCE9D5] px-3.5 py-2 text-xs font-semibold text-[#1E3624] transition hover:bg-[#CEE0C5] disabled:opacity-40"
        >
          <Code2 className="h-3.5 w-3.5" />
          Xem FHIR R4
        </button>

        <button
          type="button"
          disabled={!reportId || isExporting}
          onClick={() => onExport("fhir_json", false, status === "preliminary")}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#255C3F] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#1E4B33] disabled:opacity-40"
        >
          <FileJson className="h-3.5 w-3.5" />
          Tải FHIR (.json)
        </button>

        <button
          type="button"
          disabled={!reportId}
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 rounded-full border border-[#DDE2D9] bg-white px-3.5 py-2 text-xs font-semibold text-[#2A312C] transition hover:bg-[#F2F4F0] disabled:opacity-40"
        >
          <Printer className="h-3.5 w-3.5 text-[#5D665F]" />
          In phiếu (PDF)
        </button>
      </div>

      {xmlConflictMsg && status === "preliminary" && (
        <div className="flex items-start gap-2 rounded-2xl border border-[#EBD3A4] bg-[#FBF3E2] p-3 text-xs text-[#6E4B14]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B0731A]" />
          <div>
            <p className="font-semibold">Chặn xuất XML4 chính thức (HTTP 409 Conflict)</p>
            <p className="mt-0.5 text-[11px]">{xmlConflictMsg}</p>
          </div>
        </div>
      )}
    </div>
  );
}
