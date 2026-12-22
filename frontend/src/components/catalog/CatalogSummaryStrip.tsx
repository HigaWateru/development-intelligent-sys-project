import { BookOpen, FileText, Stethoscope } from "lucide-react";

interface CatalogSummaryStripProps {
  pathologyCount: number;
  uniqueCodeCount: number;
  serviceCount: number;
}

export function CatalogSummaryStrip({
  pathologyCount,
  uniqueCodeCount,
  serviceCount,
}: CatalogSummaryStripProps) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <div className="rounded-[22px] border border-[#E1E5DD] bg-white p-4 shadow-[0_2px_12px_rgba(20,28,22,0.03)]">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6E7770]">
            Nhóm bệnh lý X-Quang
          </span>
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F2F4F0] text-[#3E4C42]">
            <Stethoscope className="h-4 w-4" />
          </span>
        </div>
        <p className="mt-2 text-2xl font-bold tracking-tight text-[#181C19] tabular-nums">
          {pathologyCount}
        </p>
        <p className="mt-0.5 text-[11px] text-[#737C75]">Nhãn bệnh lý chuẩn CheXpert</p>
      </div>

      <div className="rounded-[22px] border border-[#D4E3CC] bg-gradient-to-br from-[#E2EEDC] to-[#D4E4CC] p-4 shadow-[0_2px_12px_rgba(20,28,22,0.03)]">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#33503A]">
            Mã ICD-10 danh mục
          </span>
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/75 text-[#255C3F]">
            <BookOpen className="h-4 w-4" />
          </span>
        </div>
        <p className="mt-2 text-2xl font-bold tracking-tight text-[#18211A] tabular-nums">
          {uniqueCodeCount}
        </p>
        <p className="mt-0.5 text-[11px] text-[#3C5842]">Ánh xạ theo chuẩn Bộ Y tế</p>
      </div>

      <div className="rounded-[22px] border border-[#E1E5DD] bg-white p-4 shadow-[0_2px_12px_rgba(20,28,22,0.03)]">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6E7770]">
            Dịch vụ kỹ thuật CĐHA
          </span>
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F2F4F0] text-[#3E4C42]">
            <FileText className="h-4 w-4" />
          </span>
        </div>
        <p className="mt-2 text-2xl font-bold tracking-tight text-[#181C19] tabular-nums">
          {serviceCount}
        </p>
        <p className="mt-0.5 text-[11px] text-[#737C75]">Chuẩn XML4 QĐ 130 &amp; LOINC</p>
      </div>
    </div>
  );
}
