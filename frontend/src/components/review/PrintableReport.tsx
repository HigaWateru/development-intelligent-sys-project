import type { DicomMetadata, MohServiceInfo, ReportStatus } from "../../types";

interface PrintableReportProps {
  reportId: string | null;
  status: ReportStatus;
  maLk: string;
  patientId: string;
  service: MohServiceInfo | undefined;
  ngayKq: string | null;
  dicomMeta: DicomMetadata | null;
  previewImageUrl: string | null;
  heatmapUrl: string | null;
  moTaVi: string;
  ketLuanVi: string;
  selectedIcd10: string[];
  maBsDocKq: string;
}

export function PrintableReport({
  reportId,
  status,
  maLk,
  patientId,
  service,
  ngayKq,
  dicomMeta,
  previewImageUrl,
  heatmapUrl,
  moTaVi,
  ketLuanVi,
  selectedIcd10,
  maBsDocKq,
}: PrintableReportProps) {
  if (!reportId) return null;

  const isPreliminary = status === "preliminary";

  return (
    <article
      id="printable-report"
      className="hidden bg-white text-slate-900 print:block"
    >
      {/* Hospital / System Header */}
      <div className="flex items-start justify-between border-b-2 border-slate-900 pb-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
            Hệ thống Chẩn đoán Hình ảnh CXR-MOH
          </p>
          <h1 className="mt-1 text-lg font-bold uppercase text-slate-900">
            Phiếu Kết quả Chẩn đoán Hình ảnh X-Quang Ngực
          </h1>
          <p className="text-xs text-slate-600">
            Phiếu kết quả chuẩn hóa theo Quyết định 130/QĐ-BYT
          </p>
        </div>
        <div className="text-right text-xs">
          <p>
            Mã phiếu: <strong className="font-mono">{reportId}</strong>
          </p>
          <p className="mt-0.5">
            Trạng thái:{" "}
            <strong>
              {status === "final"
                ? "Đã ký xác nhận"
                : status === "amended"
                  ? "Đã hiệu chỉnh"
                  : "Bản nháp chờ duyệt"}
            </strong>
          </p>
          {ngayKq && (
            <p className="mt-0.5 font-mono text-[11px] text-slate-600">
              Ngày kết quả: {ngayKq}
            </p>
          )}
        </div>
      </div>

      {isPreliminary && (
        <div className="mt-3 border-2 border-amber-500 bg-amber-50 px-3 py-2 text-center text-xs font-bold uppercase text-amber-900">
          Bản nháp — Chưa được bác sĩ ký xác nhận chính thức
        </div>
      )}

      {/* Administrative Information */}
      <table className="mt-4 w-full border-collapse border border-slate-300 text-xs">
        <tbody>
          <tr>
            <td className="w-1/4 border border-slate-300 bg-slate-50 px-3 py-1.5 font-semibold">
              Mã lượt khám
            </td>
            <td className="w-1/4 border border-slate-300 px-3 py-1.5 font-mono">{maLk || reportId}</td>
            <td className="w-1/4 border border-slate-300 bg-slate-50 px-3 py-1.5 font-semibold">
              Mã bệnh nhân
            </td>
            <td className="w-1/4 border border-slate-300 px-3 py-1.5 font-mono">
              {patientId || dicomMeta?.patient_id || "—"}
            </td>
          </tr>
          <tr>
            <td className="border border-slate-300 bg-slate-50 px-3 py-1.5 font-semibold">
              Dịch vụ kỹ thuật
            </td>
            <td className="border border-slate-300 px-3 py-1.5" colSpan={3}>
              {service
                ? `${service.ma_dich_vu} — ${service.ten_chi_so}`
                : "Chụp X-quang ngực thẳng"}
            </td>
          </tr>
          <tr>
            <td className="border border-slate-300 bg-slate-50 px-3 py-1.5 font-semibold">
              Kỹ thuật / Góc chụp
            </td>
            <td className="border border-slate-300 px-3 py-1.5">
              {dicomMeta?.modality || "X-Quang"} / {dicomMeta?.view_position || "—"}
            </td>
            <td className="border border-slate-300 bg-slate-50 px-3 py-1.5 font-semibold">
              Ngày chụp
            </td>
            <td className="border border-slate-300 px-3 py-1.5 font-mono">
              {dicomMeta?.study_date || "—"}
            </td>
          </tr>
        </tbody>
      </table>

      {/* X-Ray & Grad-CAM Images */}
      {(previewImageUrl || heatmapUrl) && (
        <div className="mt-4 grid grid-cols-2 gap-4">
          {previewImageUrl && (
            <div className="border border-slate-300 p-2 text-center">
              <img
                src={previewImageUrl}
                alt="Phim X-Quang phổi"
                className="mx-auto max-h-60 object-contain"
              />
              <p className="mt-1 text-[11px] font-medium text-slate-600">
                Hình 1: Ảnh X-Quang ngực chuẩn hóa
              </p>
            </div>
          )}
          {heatmapUrl && (
            <div className="relative border border-slate-300 p-2 text-center">
              <div className="relative mx-auto inline-block">
                {previewImageUrl && (
                  <img
                    src={previewImageUrl}
                    alt="Nền X-Quang"
                    className="max-h-60 object-contain"
                  />
                )}
                <img
                  src={heatmapUrl}
                  alt="Grad-CAM Attention"
                  className="absolute inset-0 h-full w-full object-contain opacity-55"
                />
              </div>
              <p className="mt-1 text-[11px] font-medium text-slate-600">
                Hình 2: Vùng nghi ngờ định vị bởi AI
              </p>
            </div>
          )}
        </div>
      )}

      {/* Findings & Impression */}
      <div className="mt-4 space-y-3 text-sm">
        <div>
          <h2 className="border-b border-slate-300 pb-1 text-xs font-bold uppercase text-slate-800">
            Mô tả hình ảnh
          </h2>
          <p className="mt-1.5 whitespace-pre-line leading-relaxed">{moTaVi || "—"}</p>
        </div>

        <div>
          <h2 className="border-b border-slate-300 pb-1 text-xs font-bold uppercase text-slate-800">
            Kết luận
          </h2>
          <p className="mt-1.5 whitespace-pre-line font-semibold leading-relaxed">
            {ketLuanVi || "—"}
          </p>
        </div>

        <div>
          <h2 className="border-b border-slate-300 pb-1 text-xs font-bold uppercase text-slate-800">
            Mã bệnh ICD-10
          </h2>
          <p className="mt-1.5 font-mono text-xs font-semibold">
            {selectedIcd10.length > 0 ? selectedIcd10.join(", ") : "—"}
          </p>
        </div>
      </div>

      {/* Signature Block */}
      <div className="mt-8 flex justify-end">
        <div className="w-64 text-center text-xs">
          <p className="italic text-slate-600">Ngày in phiếu: {new Date().toLocaleString("vi-VN")}</p>
          <p className="mt-2 font-bold uppercase">Bác sĩ Chẩn đoán Hình ảnh</p>
          <div className="mt-12 border-t border-dashed border-slate-400 pt-1">
            <p className="font-mono font-semibold">
              {maBsDocKq ? `CCHN: ${maBsDocKq}` : "(Chưa ký xác nhận)"}
            </p>
          </div>
        </div>
      </div>

      {/* Disclaimer Footer */}
      <footer className="mt-8 border-t border-slate-300 pt-2 text-center text-[10px] text-slate-500">
        Kết quả AI chỉ mang tính hỗ trợ sàng lọc, không thay thế chẩn đoán của bác sĩ chẩn đoán
        hình ảnh. Tài liệu được tạo từ Hệ thống Hỗ trợ Chẩn đoán Hình ảnh CXR-MOH.
      </footer>
    </article>
  );
}
