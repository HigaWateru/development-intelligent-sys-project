import type { MohServiceInfo } from "../../types";

interface MohServicesTableProps {
  services: MohServiceInfo[];
}

export function MohServicesTable({ services }: MohServicesTableProps) {
  return (
    <section className="space-y-3 rounded-[24px] border border-[#E1E5DD] bg-white p-5 shadow-[0_2px_14px_rgba(20,28,22,0.04)]">
      <div>
        <h2 className="text-sm font-bold text-[#181C19]">
          Danh mục Dịch vụ Kỹ thuật Chẩn đoán Hình ảnh
        </h2>
        <p className="text-xs text-[#667068]">
          Tra cứu mã dịch vụ kỹ thuật áp dụng theo Quyết định 130/QĐ-BYT.
        </p>
      </div>

      <div className="overflow-x-auto rounded-[20px] border border-[#E3E7DF]">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#F6F7F4] text-[10px] font-semibold uppercase tracking-wider text-[#667068]">
            <tr className="border-b border-[#E3E7DF]">
              <th className="px-4 py-3">Mã dịch vụ</th>
              <th className="px-4 py-3">Mã chỉ số</th>
              <th className="px-4 py-3">Tên dịch vụ / chỉ số</th>
              <th className="px-4 py-3">Mã chuẩn quốc tế</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#ECEFE9] bg-white">
            {services.map((svc) => (
              <tr key={svc.ma_dich_vu} className="hover:bg-[#F6F7F4]">
                <td className="px-4 py-3 font-mono font-semibold text-[#1E5337]">
                  {svc.ma_dich_vu}
                </td>
                <td className="px-4 py-3 font-mono text-[#2A312C]">{svc.ma_chi_so}</td>
                <td className="px-4 py-3 font-medium text-[#181C19]">{svc.ten_chi_so}</td>
                <td className="px-4 py-3 font-mono text-[#5D665F]">
                  {svc.loinc_code} ({svc.loinc_display})
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
