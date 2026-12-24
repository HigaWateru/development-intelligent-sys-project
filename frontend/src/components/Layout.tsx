import type { ReactNode } from "react";
import { useToast } from "../context/ToastContext";
import { useWorkstation } from "../context/WorkstationContext";
import { Header } from "./layout/Header";
import { Sidebar } from "./layout/Sidebar";
import { ToastStack } from "./layout/ToastStack";
import { PrintableReport } from "./review/PrintableReport";

interface LayoutProps {
  children: ReactNode;
}

export function Layout({ children }: LayoutProps) {
  const { toasts, dismissToast } = useToast();
  const {
    activeTab,
    setActiveTab,
    handleResetCase,
    handleQuickSearch,
    reportId,
    status,
    maLk,
    patientId,
    currentService,
    ngayKq,
    dicomMeta,
    previewImageUrl,
    heatmapUrl,
    moTaVi,
    ketLuanVi,
    selectedIcd10,
    maBsDocKq,
  } = useWorkstation();

  return (
    <div className="min-h-screen bg-[#ECEEE9] p-2.5 sm:p-4 lg:p-5">
      {/* Elevated Soft-Stone Bento App Shell */}
      <div className="mx-auto max-w-[1620px] rounded-[28px] border border-white/80 bg-[#F2F4F0]/90 p-3.5 shadow-[0_12px_42px_rgba(20,28,22,0.06)] sm:p-5 lg:flex lg:gap-5">
        <Sidebar
          activeTab={activeTab}
          onTabChange={setActiveTab}
          onNewCase={handleResetCase}
        />

        {/* Right Main Content Stage */}
        <div className="min-w-0 flex-1">
          <Header activeTab={activeTab} onQuickSearch={handleQuickSearch} />
          <main className="no-print">{children}</main>
        </div>
      </div>

      {/* Bottom-Right Floating Toast Stack */}
      <ToastStack toasts={toasts} onDismiss={dismissToast} />

      {/* Printable Official Result Sheet (hidden on screen, visible on window.print) */}
      <PrintableReport
        reportId={reportId}
        status={status}
        maLk={maLk}
        patientId={patientId}
        service={currentService}
        ngayKq={ngayKq}
        dicomMeta={dicomMeta}
        previewImageUrl={previewImageUrl}
        heatmapUrl={heatmapUrl}
        moTaVi={moTaVi}
        ketLuanVi={ketLuanVi}
        selectedIcd10={selectedIcd10}
        maBsDocKq={maBsDocKq}
      />
    </div>
  );
}
