export interface DocsParagraphElement {
  textRun?: { content?: string };
  inlineObjectElement?: { inlineObjectId?: string };
  equation?: Record<string, unknown>;
  footnoteReference?: Record<string, unknown>;
  person?: Record<string, unknown>;
  richLink?: Record<string, unknown>;
  dateElement?: Record<string, unknown>;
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
  tableOfContents?: Record<string, unknown>;
  equation?: Record<string, unknown>;
}

export interface RawGoogleDoc {
  documentId?: string;
  title?: string;
  revisionId?: string;
  inlineObjects?: Record<string, unknown>;
  positionedObjects?: Record<string, unknown>;
  body?: { content?: DocsStructuralElement[] };
}

export interface DocRichSummary {
  hasRichElements: boolean;
  imageCount: number;
  tableCount: number;
  equationCount: number;
  otherRichCount: number;
}

export function inspectDocRichContent(doc: RawGoogleDoc): DocRichSummary {
  let imageCount = 0;
  let tableCount = 0;
  let equationCount = 0;
  let otherRichCount = 0;

  const visitElements = (elements: DocsStructuralElement[] | undefined): void => {
    for (const el of elements ?? []) {
      if (el.tableOfContents) {
        otherRichCount += 1;
      }
      if (el.equation) {
        equationCount += 1;
      }
      if (el.table) {
        tableCount += 1;
        for (const row of el.table.tableRows ?? []) {
          for (const cell of row.tableCells ?? []) {
            visitElements(cell.content);
          }
        }
      }
      for (const pe of el.paragraph?.elements ?? []) {
        if (pe.inlineObjectElement) imageCount += 1;
        if (pe.equation) equationCount += 1;
        if (pe.footnoteReference) otherRichCount += 1;
        if (pe.person) otherRichCount += 1;
        if (pe.richLink) otherRichCount += 1;
        if (pe.dateElement) otherRichCount += 1;
      }
    }
  };

  visitElements(doc.body?.content);

  const inlineObjectKeys = Object.keys(doc.inlineObjects ?? {});
  if (imageCount === 0 && inlineObjectKeys.length > 0) {
    imageCount = inlineObjectKeys.length;
  }
  otherRichCount += Object.keys(doc.positionedObjects ?? {}).length;

  const hasRichElements =
    imageCount + tableCount + equationCount + otherRichCount > 0;
  return { hasRichElements, imageCount, tableCount, equationCount, otherRichCount };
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
