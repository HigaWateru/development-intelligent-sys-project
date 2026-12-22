import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  FileStack,
  Plus,
  Stethoscope,
} from "lucide-react";

export type AppTab = "diagnose" | "history" | "icd10";

interface SidebarProps {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  onNewCase: () => void;
}

export function Sidebar({ activeTab, onTabChange, onNewCase }: SidebarProps) {
  const navItems: Array<{ id: AppTab; label: string; icon: typeof Activity }> = [
    { id: "diagnose", label: "Chẩn đoán mới", icon: Activity },
    { id: "history", label: "Lịch sử phiếu", icon: FileStack },
    { id: "icd10", label: "Tra cứu mã bệnh", icon: BookOpen },
  ];

  return (
    <>
      {/* Desktop Left Navigation Rail */}
      <aside className="no-print hidden shrink-0 flex-col justify-between gap-6 lg:sticky lg:top-5 lg:flex lg:h-[calc(100vh-4rem)] lg:w-[238px] lg:self-start">
        <div className="space-y-7">
          {/* Brand Lockup */}
          <div className="flex items-center gap-3 px-2 pt-1">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#181C19] text-[#DCE9D5] shadow-[0_4px_12px_rgba(24,28,25,0.16)]">
              <Stethoscope className="h-5 w-5" />
            </div>
            <div className="leading-tight">
              <p className="text-[17px] font-bold tracking-tight text-[#181C19]">CXR-MOH</p>
              <p className="text-[11px] font-medium text-[#667068]">Radiology AI Studio</p>
            </div>
          </div>

          {/* Pill Navigation Stack */}
          <nav className="space-y-2.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onTabChange(item.id)}
                  className="group flex w-full items-center gap-2 text-left"
                >
                  <span
                    className={`flex flex-1 items-center gap-2.5 rounded-full px-4 py-3 text-[13px] font-semibold transition ${
                      isActive
                        ? "bg-[#181C19] text-white shadow-[0_6px_16px_rgba(24,28,25,0.16)]"
                        : "bg-[#E5E8E2] text-[#2A312C] hover:bg-[#DBE0D7]"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition ${
                      isActive
                        ? "bg-[#181C19] text-[#DCE9D5] shadow-[0_6px_16px_rgba(24,28,25,0.16)]"
                        : "bg-[#E5E8E2] text-[#4C564F] group-hover:bg-[#DBE0D7]"
                    }`}
                  >
                    {isActive ? (
                      <ArrowUpRight className="h-4 w-4" />
                    ) : (
                      <ArrowRight className="h-4 w-4" />
                    )}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Minimalist Quick Action Card */}
        <div className="rounded-[24px] border border-[#E1E5DD] bg-white p-4 shadow-[0_2px_14px_rgba(20,28,22,0.04)]">
          <span className="inline-flex rounded-full bg-[#DCE9D5] px-2.5 py-0.5 text-[10px] font-semibold text-[#1E3624]">
            Thao tác nhanh
          </span>
          <h3 className="mt-2.5 text-sm font-bold text-[#181C19]">Phiên làm việc mới</h3>
          <p className="mt-1 text-[11px] leading-relaxed text-[#667068]">
            Xóa dữ liệu ca hiện tại để tải phim X-quang mới lên trạm chẩn đoán.
          </p>

          <button
            type="button"
            onClick={() => {
              onTabChange("diagnose");
              onNewCase();
            }}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-full bg-[#181C19] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#2B322D]"
          >
            <Plus className="h-3.5 w-3.5" />
            Tạo ca mới
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </aside>

      {/* Mobile / Tablet Compact Top Bar */}
      <div className="no-print mb-3 flex flex-wrap items-center justify-between gap-2 rounded-[22px] border border-[#E1E5DD] bg-white px-3.5 py-2.5 shadow-[0_2px_10px_rgba(20,28,22,0.03)] lg:hidden">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#181C19] text-[#DCE9D5]">
            <Stethoscope className="h-4 w-4" />
          </div>
          <span className="text-sm font-bold tracking-tight text-[#181C19]">CXR-MOH</span>
        </div>

        <nav className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onTabChange("diagnose")}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
              activeTab === "diagnose"
                ? "bg-[#181C19] text-white"
                : "bg-[#E5E8E2] text-[#2A312C]"
            }`}
          >
            Chẩn đoán
          </button>
          <button
            type="button"
            onClick={() => onTabChange("history")}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
              activeTab === "history"
                ? "bg-[#181C19] text-white"
                : "bg-[#E5E8E2] text-[#2A312C]"
            }`}
          >
            Lịch sử
          </button>
          <button
            type="button"
            onClick={() => onTabChange("icd10")}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
              activeTab === "icd10"
                ? "bg-[#181C19] text-white"
                : "bg-[#E5E8E2] text-[#2A312C]"
            }`}
          >
            Mã bệnh
          </button>
        </nav>
      </div>
    </>
  );
}
