import { useState } from "react";
import { Check, Copy } from "lucide-react";
import type { DicomMetadata } from "../../types";

interface DicomMetadataStripProps {
  dicomMeta: DicomMetadata;
}

export function DicomMetadataStrip({ dicomMeta }: DicomMetadataStripProps) {
  const [copiedUid, setCopiedUid] = useState(false);

  const handleCopyUid = (uid: string) => {
    void navigator.clipboard.writeText(uid);
    setCopiedUid(true);
    window.setTimeout(() => setCopiedUid(false), 1800);
  };

  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-2 border-t border-[#252C27] bg-[#141916] px-4 py-3 text-[11px] sm:grid-cols-3">
      <div>
        <span className="block text-[9px] font-semibold uppercase tracking-wider text-[#7A857D]">
          Modality / ViewPosition
        </span>
        <span className="font-medium text-[#E5EAE6]">
          {dicomMeta.modality || "—"} / {dicomMeta.view_position || "—"}
        </span>
      </div>
      <div>
        <span className="block text-[9px] font-semibold uppercase tracking-wider text-[#7A857D]">
          Photometric
        </span>
        <span className="font-mono text-[10px] font-medium text-[#C5DEC0]">
          {dicomMeta.photometric_interpretation || "RGB (8-bit)"}
        </span>
      </div>
      <div>
        <span className="block text-[9px] font-semibold uppercase tracking-wider text-[#7A857D]">
          StudyDate
        </span>
        <span className="font-mono text-[10px] font-medium text-[#E5EAE6]">
          {dicomMeta.study_date || "—"}
        </span>
      </div>
      <div>
        <span className="block text-[9px] font-semibold uppercase tracking-wider text-[#7A857D]">
          Kích thước gốc
        </span>
        <span className="font-mono text-[10px] font-medium text-[#E5EAE6]">
          {dicomMeta.original_width && dicomMeta.original_height
            ? `${dicomMeta.original_width} × ${dicomMeta.original_height} px`
            : "—"}
        </span>
      </div>
      <div className="col-span-2">
        <span className="block text-[9px] font-semibold uppercase tracking-wider text-[#7A857D]">
          StudyInstanceUID (Ẩn danh PHI)
        </span>
        {dicomMeta.study_instance_uid ? (
          <div className="flex items-center gap-1.5">
            <span
              className="truncate font-mono text-[10px] text-[#CBD3CD]"
              title={dicomMeta.study_instance_uid}
            >
              {dicomMeta.study_instance_uid}
            </span>
            <button
              type="button"
              onClick={() => handleCopyUid(dicomMeta.study_instance_uid!)}
              className="shrink-0 rounded-full p-1 text-[#8D9890] hover:bg-[#242B26] hover:text-[#DCE9D5]"
              title="Sao chép StudyInstanceUID"
            >
              {copiedUid ? (
                <Check className="h-3 w-3 text-[#9BC095]" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
            </button>
          </div>
        ) : (
          <span className="text-[#6E7A72]">—</span>
        )}
      </div>
    </div>
  );
}
