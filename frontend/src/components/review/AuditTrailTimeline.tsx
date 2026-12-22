import { useState } from "react";
import { ChevronDown, ChevronUp, History } from "lucide-react";
import { formatAuditActionLabel } from "../../lib/formatters";
import type { AuditLogEntry } from "../../types";

interface AuditTrailTimelineProps {
  auditLogs: AuditLogEntry[];
}

export function AuditTrailTimeline({ auditLogs }: AuditTrailTimelineProps) {
  const [showAudit, setShowAudit] = useState(true);

  return (
    <div className="rounded-[20px] border border-[#E3E7DF] bg-[#F6F7F4]">
      <button
        type="button"
        onClick={() => setShowAudit((v) => !v)}
        className="flex w-full items-center justify-between px-4 py-2.5 text-xs font-semibold text-[#2A312C] hover:text-[#181C19]"
      >
        <span className="inline-flex items-center gap-1.5">
          <History className="h-3.5 w-3.5 text-[#2D6A4F]" />
          Lịch sử kiểm duyệt (Audit Trail) — {auditLogs.length} sự kiện
        </span>
        {showAudit ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
      </button>
      {showAudit && (
        <div className="clinical-scroll max-h-40 space-y-1.5 overflow-y-auto border-t border-[#E3E7DF] px-3.5 py-2.5 text-[11px]">
          {auditLogs.length === 0 ? (
            <p className="text-[#737C75]">Chưa có bản ghi kiểm duyệt.</p>
          ) : (
            auditLogs.map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-start justify-between gap-2 rounded-xl bg-white px-3 py-2 ring-1 ring-[#E7EAE4]"
              >
                <div>
                  <span className="font-semibold text-[#181C19]">
                    {formatAuditActionLabel(log.action)}
                  </span>
                  <span className="ml-1.5 rounded-full bg-[#DCE9D5] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#1E3624]">
                    {log.actor}
                  </span>
                  {log.detail && (
                    <p className="mt-0.5 font-mono text-[10px] text-[#6E7770]">{log.detail}</p>
                  )}
                </div>
                <span className="font-mono text-[10px] text-[#868F88] tabular-nums">
                  {new Date(log.created_at).toLocaleString("vi-VN")}
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
