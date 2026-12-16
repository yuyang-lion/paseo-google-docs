export interface DocsParagraphElement {
  textRun?: { content?: string };
}

export interface DocsStructuralElement {
  endIndex?: number;
  paragraph?: {
    paragraphStyle?: { namedStyleType?: string };
    elements?: DocsParagraphElement[];
  };
  table?: {
    tableRows?: Array<{
      tableCells?: Array<{
        content?: DocsStructuralElement[];
      }>;
    }>;
  };
}

export interface RawGoogleDoc {
  documentId?: string;
  title?: string;
  revisionId?: string;
  body?: { content?: DocsStructuralElement[] };
}

export function extractPlainText(doc: RawGoogleDoc): string {
  const parts: string[] = [];
  for (const el of doc.body?.content ?? []) {
    if (el.paragraph) {
      for (const pe of el.paragraph.elements ?? []) {
        if (pe.textRun?.content) parts.push(pe.textRun.content);
      }
    } else if (el.table) {
      for (const row of el.table.tableRows ?? []) {
        const rowCells: string[] = [];
        for (const cell of row.tableCells ?? []) {
          const cellParts: string[] = [];
          for (const cel of cell.content ?? []) {
            for (const pe of cel.paragraph?.elements ?? []) {
              if (pe.textRun?.content) cellParts.push(pe.textRun.content.trim());
            }
          }
          rowCells.push(cellParts.filter(Boolean).join(" "));
        }
        parts.push(`${rowCells.join("\t")}\n`);
      }
    }
  }
  const joined = parts.join("");
  return joined.endsWith("\n") ? joined.slice(0, -1) : joined;
}

export function extractMarkdownFallback(doc: RawGoogleDoc): string {
  const lines: string[] = [];
  for (const el of doc.body?.content ?? []) {
    if (el.paragraph) {
      const style = el.paragraph.paragraphStyle?.namedStyleType ?? "";
      const text = (el.paragraph.elements ?? [])
        .map((pe) => pe.textRun?.content ?? "")
        .join("")
        .replace(/\n$/, "");
      if (!text) {
        lines.push("");
      } else if (style.startsWith("HEADING_")) {
        const lvl = Number(style.replace("HEADING_", ""));
        const hashes = Number.isFinite(lvl) && lvl >= 1 && lvl <= 6 ? "#".repeat(lvl) : "##";
        lines.push(`${hashes} ${text}`);
      } else {
        lines.push(text);
      }
    }
  }
  return lines.join("\n").trim();
}
