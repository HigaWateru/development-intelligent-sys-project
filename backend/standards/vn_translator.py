"""Offline clinical English-to-Vietnamese radiology sentence translator."""

from __future__ import annotations

import re
from collections.abc import Callable

_SIDE_VI = {
    "left": "trái",
    "right": "phải",
    "bilateral": "hai bên",
    "bibasilar": "đáy phổi hai bên",
}

_LOBE_VI = {
    "upper lobe": "thùy trên",
    "middle lobe": "thùy giữa",
    "lower lobe": "thùy dưới",
    "lung base": "đáy phổi",
    "base": "đáy phổi",
    "lung apex": "đỉnh phổi",
    "apex": "đỉnh phổi",
    "midlung": "vùng giữa phổi",
    "mid lung": "vùng giữa phổi",
    "retrocardiac": "vùng sau tim",
    "perihilar": "vùng cạnh rốn phổi",
}

_SEVERITY_VI = {
    "mild": "nhẹ",
    "minimal": "rất nhẹ",
    "moderate": "vừa",
    "severe": "nặng",
    "small": "lượng ít",
    "large": "lượng nhiều",
    "borderline": "giáp ranh",
    "stable": "ổn định",
    "patchy": "dạng đám",
    "focal": "khu trú",
    "diffuse": "lan tỏa",
    "linear": "dạng dải",
    "basilar": "vùng đáy phổi",
}

_COSTO_CAUSE_VI = {
    "pleural effusion or scarring": "tràn dịch màng phổi hoặc xơ sẹo",
    "scarring or pleural effusion": "xơ sẹo hoặc tràn dịch màng phổi",
    "atelectasis or pleural effusion": "xẹp phổi hoặc tràn dịch màng phổi",
    "pleural effusion or atelectasis": "tràn dịch màng phổi hoặc xẹp phổi",
    "atelectasis or scarring": "xẹp phổi hoặc xơ sẹo",
    "pleural effusion": "tràn dịch màng phổi",
    "scarring": "xơ sẹo",
    "atelectasis": "xẹp phổi",
}

_WITHOUT_TARGET_VI = {
    "pneumothorax": "tràn khí màng phổi",
    "pleural effusion": "tràn dịch màng phổi",
    "consolidation": "đông đặc nhu mô phổi",
}


def _format_costophrenic_blunting(m: re.Match[str]) -> str:
    sev = f" {_SEVERITY_VI.get(m.group(1).lower(), '')}" if m.group(1) else ""
    side = _SIDE_VI.get(m.group(2).lower(), m.group(2))
    cause_raw = (m.group(3) or "").strip().lower()
    without_qual = (m.group(4) or "").strip().lower()
    without_raw = (m.group(5) or "").strip().lower()

    parts = [f"Tù{sev} góc sườn hoành {side}"]
    if cause_raw:
        cause_vi = _COSTO_CAUSE_VI.get(
            cause_raw,
            translate_cxr_to_vietnamese(cause_raw).rstrip("."),
        )
        parts.append(f", có thể do {cause_vi.lower()}")
    if without_raw:
        target_vi = _WITHOUT_TARGET_VI.get(without_raw, without_raw)
        prefix = ", chưa thấy rõ " if without_qual == "definite" else ", không thấy "
        parts.append(f"{prefix}{target_vi}")
    return "".join(parts) + "."


_SENTENCE_RULES: tuple[tuple[re.Pattern[str], object], ...] = (
    # Normal heart / mediastinum / lungs
    (
        re.compile(
            r"^(?:the\s+)?heart(?:\s+size)?(?:\s+and\s+(?:pulmonary\s+vasculature|mediastin\w+))?\s+"
            r"(?:is|are|appears?)\s+(?:normal(?:\s+in\s+size)?|within\s+normal\s+limits)\.?$",
            re.IGNORECASE,
        ),
        "Kích thước bóng tim bình thường.",
    ),
    (
        re.compile(
            r"^(?:the\s+)?mediastin(?:um|al\s+contours?)\s+"
            r"(?:is|are|remains?)\s+(?:unremarkable|normal|within\s+normal\s+limits)\.?$",
            re.IGNORECASE,
        ),
        "Trung thất trong giới hạn bình thường.",
    ),
    (
        re.compile(
            r"^(?:the\s+|both\s+)?lungs\s+are\s+(?:well-?(?:expanded|inflated)\s+and\s+)?clear\.?$",
            re.IGNORECASE,
        ),
        "Hai trường phổi nở tốt và sáng đều.",
    ),
    (
        re.compile(
            r"^(?:there\s+(?:is|are)\s+)?no\s+(?:evidence\s+of\s+)?"
            r"(?:pleural\s+effusion\s+or\s+pneumothorax|pneumothorax\s+or\s+pleural\s+effusion)"
            r"(?:\s+(?:identified|seen|noted|present))?\.?$",
            re.IGNORECASE,
        ),
        "Không thấy tràn dịch hay tràn khí màng phổi.",
    ),
    (
        re.compile(
            r"^(?:there\s+(?:is|are)\s+)?no\s+(?:focal\s+)?(?:air\s*space\s+)?"
            r"(?:consolidation|opacity|opacities|disease)(?:\s+to\s+suggest\s+(?:a\s+)?pneumonia)?"
            r"(?:\s+or\s+pleural\s+effusion)?(?:\s+(?:identified|seen|noted|present))?\.?$",
            re.IGNORECASE,
        ),
        "Không thấy tổn thương đông đặc hay đám mờ khu trú nhu mô phổi.",
    ),
    (
        re.compile(
            r"^no\s+(?:focal\s+)?consolidation(?:\s+or\s+pleural\s+effusion)?"
            r"(?:\s+(?:identified|seen|noted))?\.?$",
            re.IGNORECASE,
        ),
        "Không thấy đông đặc nhu mô phổi hay tràn dịch màng phổi.",
    ),
    (
        re.compile(
            r"^no\s+acute\s+(?:cardiopulmonary\s+)?"
            r"(?:disease|abnormality|abnormalities|process|findings?)\.?$",
            re.IGNORECASE,
        ),
        "Hiện tại chưa phát hiện bất thường tim phổi cấp tính.",
    ),
    (
        re.compile(r"^no\s+active\s+(?:cardiopulmonary\s+)?disease\.?$", re.IGNORECASE),
        "Chưa ghi nhận bệnh lý tiến triển.",
    ),
    (
        re.compile(
            r"^(?:the\s+)?bony\s+structures(?:\s+of\s+the\s+thorax)?\s+"
            r"(?:are|appear)\s+intact\.?$",
            re.IGNORECASE,
        ),
        "Khung xương lồng ngực nguyên vẹn.",
    ),
    (
        re.compile(
            r"^no\s+acute\s+(?:bony|osseous)\s+(?:abnormality|abnormalities|findings?)\.?$",
            re.IGNORECASE,
        ),
        "Không thấy bất thường xương cấp tính.",
    ),
    # Cardiomegaly variants
    (
        re.compile(
            r"^(?:the\s+)?heart\s+(?:is|appears)\s+(?:(mildly|moderately|severely)\s+)?"
            r"(?:enlarged|large)(?:\s+but\s+stable(?:\s+in\s+size)?)?"
            r"(?:\s+compared\s+to\s+prior(?:\s+study|\s+exam)?)?\.?$",
            re.IGNORECASE,
        ),
        lambda m: (
            "Bóng tim to"
            + (f" mức độ {_SEVERITY_VI.get(m.group(1).lower(), '')}" if m.group(1) else "")
            + (", kích thước ổn định so với phim trước." if "stable" in m.group(0).lower() else ".")
        ),
    ),
    (
        re.compile(
            r"^(?:(\d+)\.\s*)?(?:(stable|mild|moderate|severe|borderline)\s+)?cardiomegaly"
            r"(?:\s+without\s+acute\s+(?:pulmonary\s+)?(?:disease|findings|abnormality))?\.?$",
            re.IGNORECASE,
        ),
        lambda m: (
            (f"{m.group(1)}. " if m.group(1) else "")
            + "Tim to"
            + (f" ({_SEVERITY_VI.get(m.group(2).lower(), m.group(2))})" if m.group(2) else "")
            + (
                ", không kèm tổn thương phổi cấp tính."
                if "without acute" in m.group(0).lower()
                else "."
            )
        ),
    ),
    # Pleural effusion / fluid
    (
        re.compile(
            r"^(?:there\s+is\s+(?:a\s+)?)?(small|moderate|large)?\s*"
            r"(?:amount\s+of\s+)?(left|right|bilateral)?\s*"
            r"pleural\s+(?:effusion|fluid)s?(?:\s+(?:is|are)\s+present)?\.?$",
            re.IGNORECASE,
        ),
        lambda m: (
            "Tràn dịch màng phổi"
            + (f" {_SIDE_VI.get(m.group(2).lower(), '')}" if m.group(2) else "")
            + (f" ({_SEVERITY_VI.get(m.group(1).lower(), '')})" if m.group(1) else "")
            + "."
        ),
    ),
    # Hemidiaphragm elevation
    (
        re.compile(
            r"^(?:there\s+is\s+)?(?:(mild|minimal|moderate)\s+)?elevation\s+of\s+the\s+"
            r"(left|right)\s+hemidiaphragm\.?$",
            re.IGNORECASE,
        ),
        lambda m: (
            f"Vòm hoành {_SIDE_VI.get(m.group(2).lower(), m.group(2))} nâng cao"
            + (f" {_SEVERITY_VI.get(m.group(1).lower(), '')}" if m.group(1) else "")
            + "."
        ),
    ),
    # Prominence of pulmonary vasculature / aortic tortuosity
    (
        re.compile(
            r"^(?:there\s+is\s+)?(?:(mild|moderate)\s+)?prominence\s+of\s+the\s+"
            r"pulmonary\s+vasculature\.?$",
            re.IGNORECASE,
        ),
        lambda m: (
            "Tuần hoàn phổi nổi"
            + (f" {_SEVERITY_VI.get(m.group(1).lower(), '')}" if m.group(1) else "")
            + "."
        ),
    ),
    (
        re.compile(
            r"^(?:(mild|moderate)\s+)?tortuosity\s+of\s+the\s+thoracic\s+aorta\.?$",
            re.IGNORECASE,
        ),
        lambda m: (
            "Động mạch chủ ngực uốn lượn"
            + (f" {_SEVERITY_VI.get(m.group(1).lower(), '')}" if m.group(1) else "")
            + "."
        ),
    ),
    # Costophrenic angle blunting / scarring / effusion
    (
        re.compile(
            r"^(?:there\s+(?:is|are)\s+)?(?:(mild|minimal|moderate|small)\s+)?"
            r"blunting\s+of\s+the\s+(left|right|bilateral)\s+costophrenic(?:\s+(?:angle|sulcus))?"
            r"(?:\s*,?\s*which\s+(?:may|could)\s+represent\s+(.+?))?"
            r"(?:\s+without\s+(?:(definite|visible)\s+)?"
            r"(pneumothorax|pleural\s+effusion|consolidation))?\.?$",
            re.IGNORECASE,
        ),
        _format_costophrenic_blunting,
    ),
    # Atelectasis / scarring in lung zones
    (
        re.compile(
            r"^(?:there\s+(?:is|are)\s+)?(?:(mild|minimal|moderate|linear|subsegmental|patchy|"
            r"bibasilar|basilar)\s+)?atelectasis(?:\s+or\s+scarring)?"
            r"(?:\s+(?:in|at)\s+the\s+(left|right|bilateral)\s+(?:lung\s+base|lower\s+lobe|midlung))?"
            r"\.?$",
            re.IGNORECASE,
        ),
        lambda m: (
            "Xẹp phổi"
            + (" hoặc xơ sẹo" if "scarring" in m.group(0).lower() else "")
            + (f" {_SEVERITY_VI.get(m.group(1).lower(), '')}" if m.group(1) else "")
            + (
                f" ở vùng đáy phổi {_SIDE_VI.get(m.group(2).lower(), m.group(2))}"
                if m.group(2)
                else ""
            )
            + "."
        ),
    ),
    # Pneumonia / follow-up hints
    (
        re.compile(
            r"^this\s+(?:may|could)\s+represent\s+(?:a\s+)?pneumonia\.?$",
            re.IGNORECASE,
        ),
        "Hình ảnh gợi ý viêm phổi.",
    ),
    (
        re.compile(
            r"^follow-?up\s+(?:imaging|radiograph|chest\s+x-ray)\s+"
            r"(?:would\s+be\s+helpful|is\s+recommended).*$",
            re.IGNORECASE,
        ),
        "Đề nghị chụp kiểm tra theo dõi nếu có nghi ngờ lâm sàng.",
    ),
)

_PHRASE_REPLACEMENTS: tuple[tuple[re.Pattern[str], str | Callable[[re.Match[str]], str]], ...] = (
    (re.compile(r"\bthere\s+is\s+no\b", re.IGNORECASE), "không thấy"),
    (re.compile(r"\bthere\s+are\s+no\b", re.IGNORECASE), "không thấy"),
    (re.compile(r"\bthere\s+is\b", re.IGNORECASE), "ghi nhận"),
    (re.compile(r"\bthere\s+are\b", re.IGNORECASE), "ghi nhận"),
    (re.compile(r"\bwithin\s+normal\s+limits\b", re.IGNORECASE), "trong giới hạn bình thường"),
    (
        re.compile(r"\bcompared\s+to\s+prior(?:\s+study|\s+exam)?\b", re.IGNORECASE),
        "so với phim trước",
    ),
    (re.compile(r"\bpulmonary\s+edema\b", re.IGNORECASE), "phù phổi"),
    (re.compile(r"\bpulmonary\s+congestion\b", re.IGNORECASE), "sung huyết phổi"),
    (re.compile(r"\bwhich\s+(?:may|could)\s+represent\b", re.IGNORECASE), "có thể do"),
    (re.compile(r"\b(?:may|could)\s+represent\b", re.IGNORECASE), "có thể do"),
    (re.compile(r"\bblunting\s+of\s+the\s+(?:right|left|bilateral)\s+costophrenic"
                r"(?:\s+(?:angle|sulcus))?\b", re.IGNORECASE),
     lambda m: (
         "tù góc sườn hoành "
         + ("phải" if "right" in m.group(0).lower()
            else ("trái" if "left" in m.group(0).lower() else "hai bên"))
     )),
    (re.compile(r"\bcostophrenic\s+(?:angle|sulcus|angles)\b", re.IGNORECASE), "góc sườn hoành"),
    (re.compile(r"\bscarring\b", re.IGNORECASE), "xơ sẹo"),
    (re.compile(r"\bpulmonary\s+fibrosis\b", re.IGNORECASE), "xơ phổi"),
    (re.compile(r"\binterstitial\s+markings\b", re.IGNORECASE), "tổn thương kẽ"),
    (re.compile(r"\bcalcified\s+granuloma(?:s)?\b", re.IGNORECASE), "u hạt vôi hóa"),
    (re.compile(r"\btortuous\b", re.IGNORECASE), "uốn lượn"),
    (re.compile(r"\bthoracic\s+aorta\b", re.IGNORECASE), "động mạch chủ ngực"),
    (re.compile(r"\bpleural\s+effusion(?:s)?\b", re.IGNORECASE), "tràn dịch màng phổi"),
    (re.compile(r"\bpleural\s+fluid\b", re.IGNORECASE), "dịch màng phổi"),
    (re.compile(r"\bpleural\s+thickening\b", re.IGNORECASE), "dày màng phổi"),
    (re.compile(r"\bpneumothorax(?:es)?\b", re.IGNORECASE), "tràn khí màng phổi"),
    (re.compile(r"\bcardiomegaly\b", re.IGNORECASE), "tim to"),
    (re.compile(r"\bcardiomediastinal\s+silhouette\b", re.IGNORECASE), "bóng tim - trung thất"),
    (re.compile(r"\bcardiac\s+silhouette\b", re.IGNORECASE), "bóng tim"),
    (re.compile(r"\bmediastinal\s+contour(?:s)?\b", re.IGNORECASE), "đường viền trung thất"),
    (re.compile(r"\batelecta(?:sis|tic)\b", re.IGNORECASE), "xẹp phổi"),
    (re.compile(r"\bconsolidat(?:ion|ive)\b", re.IGNORECASE), "đông đặc nhu mô phổi"),
    (
        re.compile(r"\bair\s*space\s+(?:disease|opacity|opacities)\b", re.IGNORECASE),
        "tổn thương mờ phế nang",
    ),
    (re.compile(r"\bpneumonia\b", re.IGNORECASE), "viêm phổi"),
    (re.compile(r"\bopacit(?:y|ies)\b", re.IGNORECASE), "đám mờ"),
    (re.compile(r"\binfiltrate(?:s)?\b", re.IGNORECASE), "thâm nhiễm"),
    (re.compile(r"\bnodule(?:s)?\b", re.IGNORECASE), "nốt mờ"),
    (re.compile(r"\bmass(?:es)?\b", re.IGNORECASE), "khối mờ"),
    (re.compile(r"\bgranuloma(?:s)?\b", re.IGNORECASE), "u hạt"),
    (re.compile(r"\bfracture(?:s|d)?\b", re.IGNORECASE), "gãy xương"),
    (re.compile(r"\bdegenerative\s+changes?\b", re.IGNORECASE), "biến đổi thoái hóa"),
    (re.compile(r"\bthoracic\s+spine\b", re.IGNORECASE), "cột sống ngực"),
    (re.compile(r"\bpicc\s+line\b", re.IGNORECASE), "ống thông PICC"),
    (re.compile(r"\bng\s+tube\b", re.IGNORECASE), "ống thông dạ dày"),
    (re.compile(r"\bcatheter\b", re.IGNORECASE), "ống thông"),
    (re.compile(r"\bpacemaker\b", re.IGNORECASE), "máy tạo nhịp tim"),
    (re.compile(r"\bsternotomy\b", re.IGNORECASE), "chỉ thép xương ức"),
    (re.compile(r"\bright\s+upper\s+lobe\b", re.IGNORECASE), "thùy trên phổi phải"),
    (re.compile(r"\bright\s+middle\s+lobe\b", re.IGNORECASE), "thùy giữa phổi phải"),
    (re.compile(r"\bright\s+lower\s+lobe\b", re.IGNORECASE), "thùy dưới phổi phải"),
    (re.compile(r"\bleft\s+upper\s+lobe\b", re.IGNORECASE), "thùy trên phổi trái"),
    (re.compile(r"\bleft\s+lower\s+lobe\b", re.IGNORECASE), "thùy dưới phổi trái"),
    (re.compile(r"\bright\s+lung\s+base\b", re.IGNORECASE), "đáy phổi phải"),
    (re.compile(r"\bleft\s+lung\s+base\b", re.IGNORECASE), "đáy phổi trái"),
    (re.compile(r"\bbilateral\b", re.IGNORECASE), "hai bên"),
    (re.compile(r"\bpatchy\b", re.IGNORECASE), "dạng đám"),
    (re.compile(r"\bmild\b", re.IGNORECASE), "nhẹ"),
    (re.compile(r"\bmoderate\b", re.IGNORECASE), "vừa"),
    (re.compile(r"\bsevere\b", re.IGNORECASE), "nặng"),
    (re.compile(r"\bsmall\b", re.IGNORECASE), "nhỏ"),
    (re.compile(r"\blarge\b", re.IGNORECASE), "lớn"),
    (re.compile(r"\bhemidiaphragm\b", re.IGNORECASE), "vòm hoành"),
    (re.compile(r"\bright\b", re.IGNORECASE), "bên phải"),
    (re.compile(r"\bleft\b", re.IGNORECASE), "bên trái"),
    (re.compile(r"\bwithout\s+definite\b", re.IGNORECASE), "chưa thấy rõ"),
    (re.compile(r"\bwithout\s+visible\b", re.IGNORECASE), "không thấy"),
    (re.compile(r"\bdefinite\b", re.IGNORECASE), "rõ ràng"),
    (re.compile(r"\bwithout\b", re.IGNORECASE), "không kèm"),
    (re.compile(r"\bno\b", re.IGNORECASE), "không"),
    (re.compile(r"\bin\s+the\b", re.IGNORECASE), "ở"),
    (re.compile(r"\bor\b", re.IGNORECASE), "hoặc"),
    (re.compile(r"\band\b", re.IGNORECASE), "và"),
    (re.compile(r"\bwith\b", re.IGNORECASE), "kèm"),
    (re.compile(r"\bvisible\b", re.IGNORECASE), "rõ"),
    (re.compile(r"\bpresent\b", re.IGNORECASE), "hiện diện"),
    (re.compile(r"\bnoted\b", re.IGNORECASE), "ghi nhận"),
    (re.compile(r"\bseen\b", re.IGNORECASE), "thấy"),
    (re.compile(r"\bidentified\b", re.IGNORECASE), "phát hiện"),
)


def _translate_sentence(sentence: str) -> str:
    s = sentence.strip()
    if not s:
        return ""

    prefix = ""
    num_match = re.match(r"^(\d+\.)\s+(.*)$", s)
    if num_match:
        prefix = f"{num_match.group(1)} "
        s = num_match.group(2).strip()
        if not s:
            return prefix.strip()

    for pattern, target in _SENTENCE_RULES:
        m = pattern.match(s)
        if m:
            body = target(m) if callable(target) else str(target)
            return f"{prefix}{body}"

    translated = s
    for pattern, repl in _PHRASE_REPLACEMENTS:
        translated = pattern.sub(repl, translated)
    translated = re.sub(r"\s+", " ", translated).strip()
    if translated and translated[0].islower():
        translated = translated[0].upper() + translated[1:]
    return f"{prefix}{translated}"


def translate_cxr_to_vietnamese(text: str) -> str:
    """Translate English chest X-ray report text (Findings/Impression) to Vietnamese."""
    cleaned = re.sub(r"\s+", " ", (text or "")).strip()
    if not cleaned:
        return ""

    # Split on sentence endings while keeping standalone numbered prefixes (e.g. "1.") attached.
    raw_parts = re.split(r"(?<=[.!?])\s+(?=[A-Z0-9-])", cleaned)
    merged_parts: list[str] = []
    for part in raw_parts:
        stripped = part.strip()
        if not stripped:
            continue
        if merged_parts and re.fullmatch(r"\d+\.", merged_parts[-1]):
            merged_parts[-1] = f"{merged_parts[-1]} {stripped}"
        else:
            merged_parts.append(stripped)

    translated_parts = [_translate_sentence(part) for part in merged_parts]
    return "\n".join(p for p in translated_parts if p)
