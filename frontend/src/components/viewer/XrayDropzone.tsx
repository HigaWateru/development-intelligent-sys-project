import { FileImage, Upload } from "lucide-react";
import { formatFileSize } from "../../lib/formatters";

interface XrayDropzoneProps {
  selectedFile: File | null;
  isDraggingFile: boolean;
  onDragOver: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragLeave: () => void;
  onDrop: (e: React.DragEvent<HTMLDivElement>) => void;
  onClick: () => void;
}

export function XrayDropzone({
  selectedFile,
  isDraggingFile,
  onDragOver,
  onDragLeave,
  onDrop,
  onClick,
}: XrayDropzoneProps) {
  const isSelectedDcm = selectedFile?.name.toLowerCase().endsWith(".dcm") ?? false;

  return (
    <div
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onClick={onClick}
      className={`m-3 flex h-[350px] cursor-pointer flex-col items-center justify-center rounded-[20px] border-2 border-dashed p-6 text-center transition ${
        isDraggingFile
          ? "border-[#A3C49B] bg-[#1E2A20]"
          : "border-[#303933] bg-[#151A17] hover:border-[#6F8F6A] hover:bg-[#19201B]"
      }`}
    >
      {isSelectedDcm && selectedFile ? (
        <div className="max-w-sm space-y-2.5">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#243227] text-[#C5DEC0] ring-1 ring-[#4F6A52]">
            <FileImage className="h-6 w-6" />
          </div>
          <p className="text-sm font-semibold text-[#DCE9D5]">
            Đã nạp tệp DICOM: {selectedFile.name}
          </p>
          <p className="text-xs text-[#9AA59D]">
            Dung lượng: {formatFileSize(selectedFile.size)}
          </p>
          <p className="rounded-2xl bg-[#1E2520] px-3.5 py-2.5 text-[11px] leading-relaxed text-[#C7D0C9] ring-1 ring-[#303B33]">
            Trình duyệt không hiển thị trực tiếp định dạng <code>.dcm</code>. Hãy bấm{" "}
            <strong className="text-[#DCE9D5]">&ldquo;Phân tích X-Quang&rdquo;</strong> bên dưới
            để Backend xử lý chuẩn hóa <code>MONOCHROME1→2</code> + Windowing và trả ảnh xem
            trước.
          </p>
        </div>
      ) : (
        <>
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#1F2721] text-[#B8D4B2] ring-1 ring-[#354238]">
            <Upload className="h-6 w-6" />
          </div>
          <p className="text-sm font-semibold text-[#EEF1ED]">
            Kéo thả hoặc nhấn để chọn phim X-quang phổi
          </p>
          <p className="mt-1.5 text-xs text-[#9AA59D]">
            Hỗ trợ chuẩn <strong className="text-[#DCE9D5]">DICOM (.dcm, ≤ 25 MB)</strong>,{" "}
            <strong className="text-[#DCE9D5]">PNG / JPG / JPEG (≤ 15 MB)</strong>
          </p>
          <p className="mt-3 text-[11px] text-[#6E7A72]">
            Ảnh bệnh nhân không lưu vào localStorage / IndexedDB trình duyệt.
          </p>
        </>
      )}
    </div>
  );
}
