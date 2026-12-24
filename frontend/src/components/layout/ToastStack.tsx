import { AlertTriangle, CheckCircle2, X, XCircle } from "lucide-react";
import type { ToastMessage } from "../../types";

interface ToastStackProps {
  toasts: ToastMessage[];
  onDismiss: (id: number) => void;
}

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div className="no-print pointer-events-none fixed right-4 bottom-4 z-40 flex w-full max-w-sm flex-col gap-2 px-2 sm:right-6 sm:bottom-6">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto flex items-start gap-2.5 rounded-2xl px-4 py-3 text-xs font-medium shadow-[0_8px_24px_rgba(20,28,22,0.12)] ring-1 backdrop-blur ${
            t.kind === "error"
              ? "bg-[#FDF5F5]/95 text-[#A12828] ring-[#F2C6C6]"
              : t.kind === "warning"
                ? "bg-[#FBF3E2]/95 text-[#6E4B14] ring-[#EBD3A4]"
                : "bg-[#181C19]/95 text-[#EEF1ED] ring-[#2D362F]"
          }`}
        >
          {t.kind === "error" && <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#C23B3B]" />}
          {t.kind === "warning" && (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#C48224]" />
          )}
          {t.kind === "success" && (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#A8CFA3]" />
          )}
          <span className="flex-1 leading-relaxed">{t.text}</span>
          <button
            type="button"
            onClick={() => onDismiss(t.id)}
            className="shrink-0 rounded-full p-0.5 opacity-65 hover:opacity-100"
            aria-label="Đóng thông báo"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
