import type { ReactNode } from "react";

export function renderXmlHighlighted(xml: string): ReactNode {
  const lines = xml.split("\n");
  return lines.map((line, i) => {
    const tokens = line.split(/(<\/?[a-zA-Z0-9_:-]+(?:\s+[^>]*)?\/?>)/g);
    return (
      <div key={i} className="leading-relaxed">
        <span className="mr-4 inline-block w-7 select-none text-right text-[#56635A]">
          {i + 1}
        </span>
        {tokens.map((tok, idx) => {
          if (tok.startsWith("<?")) {
            return (
              <span key={idx} className="text-[#8E9B91]">
                {tok}
              </span>
            );
          }
          if (tok.startsWith("<")) {
            return (
              <span key={idx} className="text-[#A8CFA3]">
                {tok}
              </span>
            );
          }
          return (
            <span key={idx} className="text-[#F1DFC0]">
              {tok}
            </span>
          );
        })}
      </div>
    );
  });
}

export function renderJsonHighlighted(jsonText: string): ReactNode {
  const lines = jsonText.split("\n");
  return lines.map((line, i) => {
    const keyMatch = line.match(/^(\s*)("[^"]+")(\s*:\s*)(.*)$/);
    if (!keyMatch) {
      return (
        <div key={i} className="leading-relaxed">
          <span className="mr-4 inline-block w-7 select-none text-right text-[#56635A]">
            {i + 1}
          </span>
          <span className="text-[#C7D0C9]">{line}</span>
        </div>
      );
    }

    const [, indent, key, colon, value] = keyMatch;
    const trimmedVal = value.trim();
    let valClass = "text-[#F1DFC0]";
    if (trimmedVal.startsWith("true") || trimmedVal.startsWith("false")) {
      valClass = "text-[#B8D4B2]";
    } else if (trimmedVal.startsWith("null")) {
      valClass = "text-[#8E9B91]";
    } else if (/^-?\d/.test(trimmedVal)) {
      valClass = "text-[#94C9A9]";
    } else if (trimmedVal.startsWith("{") || trimmedVal.startsWith("[")) {
      valClass = "text-[#C7D0C9]";
    }

    return (
      <div key={i} className="leading-relaxed">
        <span className="mr-4 inline-block w-7 select-none text-right text-[#56635A]">
          {i + 1}
        </span>
        <span>{indent}</span>
        <span className="text-[#B5D6C7]">{key}</span>
        <span className="text-[#8E9B91]">{colon}</span>
        <span className={valClass}>{value}</span>
      </div>
    );
  });
}
