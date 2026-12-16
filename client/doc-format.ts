export type DocFormatAction =
  | "h1"
  | "h2"
  | "h3"
  | "bold"
  | "italic"
  | "bulletList"
  | "numberedList"
  | "checklist"
  | "quote"
  | "codeBlock"
  | "table"
  | "divider";

export interface DocSelection {
  start: number;
  end: number;
}

export interface DocFormatResult {
  content: string;
  selection: DocSelection;
}

function clampSelection(content: string, selection?: DocSelection): DocSelection {
  const max = content.length;
  const rawStart = Number.isFinite(selection?.start) ? Number(selection?.start) : max;
  const rawEnd = Number.isFinite(selection?.end) ? Number(selection?.end) : rawStart;
  const start = Math.min(Math.max(Math.trunc(rawStart), 0), max);
  const end = Math.min(Math.max(Math.trunc(rawEnd), 0), max);
  return start <= end ? { start, end } : { start: end, end: start };
}

function applyInlineWrap(
  content: string,
  selection: DocSelection,
  marker: string,
): DocFormatResult {
  const before = content.slice(0, selection.start);
  const selected = content.slice(selection.start, selection.end);
  const after = content.slice(selection.end);
  const nextContent = `${before}${marker}${selected}${marker}${after}`;
  const innerStart = selection.start + marker.length;
  const innerEnd = innerStart + selected.length;
  return {
    content: nextContent,
    selection: { start: innerStart, end: innerEnd },
  };
}

function applyLinePrefix(
  content: string,
  selection: DocSelection,
  prefix: string,
  options?: { stripHeading?: boolean; stripPattern?: RegExp },
): DocFormatResult {
  const cursor = selection.start;
  const lineStart = cursor === 0 ? 0 : content.lastIndexOf("\n", cursor - 1) + 1;
  const nextNewline = content.indexOf("\n", cursor);
  const lineEnd = nextNewline === -1 ? content.length : nextNewline;
  const line = content.slice(lineStart, lineEnd);

  let nextLine: string;
  if (line.startsWith(prefix)) {
    nextLine = line.slice(prefix.length);
  } else {
    let baseLine = line;
    if (options?.stripHeading) {
      baseLine = baseLine.replace(/^#{1,6}\s+/, "");
    } else if (options?.stripPattern) {
      baseLine = baseLine.replace(options.stripPattern, "");
    }
    nextLine = `${prefix}${baseLine}`;
  }

  const delta = nextLine.length - line.length;
  const nextContent = `${content.slice(0, lineStart)}${nextLine}${content.slice(lineEnd)}`;
  const nextStart = Math.max(lineStart, selection.start + delta);
  const nextEnd = Math.max(lineStart, selection.end + delta);
  return {
    content: nextContent,
    selection: { start: nextStart, end: Math.max(nextStart, nextEnd) },
  };
}

function insertBlock(
  content: string,
  selection: DocSelection,
  snippet: string,
  cursorOffsetInSnippet?: number,
): DocFormatResult {
  const insertAt = selection.end;
  const nextContent = `${content.slice(0, insertAt)}${snippet}${content.slice(insertAt)}`;
  const cursor =
    insertAt + (cursorOffsetInSnippet === undefined ? snippet.length : cursorOffsetInSnippet);
  return { content: nextContent, selection: { start: cursor, end: cursor } };
}

export function applyDocFormatSnippet(
  content: string,
  action: DocFormatAction,
  selection?: DocSelection,
): DocFormatResult {
  const source = String(content ?? "");
  const sel = clampSelection(source, selection);

  switch (action) {
    case "bold":
      return applyInlineWrap(source, sel, "**");
    case "italic":
      return applyInlineWrap(source, sel, "*");
    case "h1":
      return applyLinePrefix(source, sel, "# ", { stripHeading: true });
    case "h2":
      return applyLinePrefix(source, sel, "## ", { stripHeading: true });
    case "h3":
      return applyLinePrefix(source, sel, "### ", { stripHeading: true });
    case "bulletList":
      return applyLinePrefix(source, sel, "- ");
    case "numberedList":
      return applyLinePrefix(source, sel, "1. ", { stripPattern: /^\d+\.\s+/ });
    case "checklist":
      return applyLinePrefix(source, sel, "- [ ] ");
    case "quote":
      return applyLinePrefix(source, sel, "> ");
    case "codeBlock": {
      const selected = source.slice(sel.start, sel.end);
      if (selected) {
        const snippet = `\n\`\`\`\n${selected}\n\`\`\`\n`;
        const nextContent = `${source.slice(0, sel.start)}${snippet}${source.slice(sel.end)}`;
        const innerStart = sel.start + 5;
        return {
          content: nextContent,
          selection: { start: innerStart, end: innerStart + selected.length },
        };
      }
      const snippet = "\n```\n\n```\n";
      return insertBlock(source, sel, snippet, 5);
    }
    case "table": {
      const snippet = "\n|  |  |  |\n| --- | --- | --- |\n|  |  |  |\n";
      return insertBlock(source, sel, snippet);
    }
    case "divider":
      return insertBlock(source, sel, "\n---\n");
    default:
      return { content: source, selection: sel };
  }
}
