import { Activity, FileStack, Stethoscope } from "lucide-react";
import type { ReadyResponse } from "../types/api";

interface HeaderProps {
  ready: ReadyResponse | null;
  activeTab: "diagnose" | "history";
  onTabChange: (tab: "diagnose" | "history") => void;
}

export function Header({ ready, activeTab, onTabChange }: HeaderProps) {
  const isReady = ready?.status === "ready";

  return (
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-600 text-white shadow-sm">
            <Stethoscope className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-semibold tracking-tight text-slate-900">
              CXR-MOH Diagnostic Platform
            </h1>
            <p className="text-xs text-slate-500">
              X-Quang Phổi AI • Grad-CAM • Chuẩn Bộ Y tế (DICOM / XML4 QĐ 130 / HL7 FHIR R4)
            </p>
          </div>
        </div>

        <nav className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => onTabChange("diagnose")}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition ${
              activeTab === "diagnose"
                ? "bg-white text-teal-700 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Activity className="h-4 w-4" />
            Chẩn đoán mới
          </button>
          <button
            type="button"
            onClick={() => onTabChange("history")}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition ${
              activeTab === "history"
                ? "bg-white text-teal-700 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <FileStack className="h-4 w-4" />
            Lịch sử phiếu
          </button>
        </nav>

        <div className="flex items-center gap-2 text-xs">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium ${
              isReady
                ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                : "bg-amber-50 text-amber-700 ring-1 ring-amber-200"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${isReady ? "bg-emerald-500" : "bg-amber-500"}`}
            />
            {isReady ? "API Ready" : "Checking API..."}
          </span>
          {ready && (
            <>
              <span className="hidden rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-600 md:inline">
                Engine: {ready.engine_mode}
              </span>
              <span className="hidden rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-600 md:inline">
                VLM: {ready.vlm_enabled ? (ready.vlm_ready ? "ON" : "Wait") : "OFF (Template)"}
              </span>
              <span className="hidden rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-600 lg:inline">
                RAM: {Math.round(ready.ram_used_mb)} MB
              </span>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
