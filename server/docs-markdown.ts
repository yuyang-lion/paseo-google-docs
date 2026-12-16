export interface InlineStyle {
  bold?: boolean;
  italic?: boolean;
  strikethrough?: boolean;
  code?: boolean;
  link?: string;
}

interface InlineChunk {
  text: string;
  style: InlineStyle;
}

type LineKind = "normal" | "heading" | "bullet" | "numbered" | "todo" | "quote" | "code";

interface ParsedLine {
  text: string;
  kind: LineKind;
  headingLevel?: number;
  chunks: InlineChunk[];
}

export function isSafeLinkUrl(rawUrl: string): boolean {
  const url = rawUrl.trim();
  if (!url) return false;
  if (/[\u0000-\u001f\u007f\s]/.test(url)) return false;
  return /^https?:\/\//i.test(url) || /^mailto:/i.test(url);
}

function isWordChar(value: string | undefined): boolean {
  return Boolean(value && /[A-Za-z0-9]/.test(value));
}

function styleKey(style: InlineStyle): string {
  return JSON.stringify([
    Boolean(style.bold),
    Boolean(style.italic),
    Boolean(style.strikethrough),
    Boolean(style.code),
    style.link ?? "",
  ]);
}

function mergeChunks(chunks: InlineChunk[]): InlineChunk[] {
  const merged: InlineChunk[] = [];
  for (const chunk of chunks) {
    if (!chunk.text) continue;
    const last = merged[merged.length - 1];
    if (last && styleKey(last.style) === styleKey(chunk.style)) {
      last.text += chunk.text;
    } else {
      merged.push({ text: chunk.text, style: { ...chunk.style } });
    }
  }
  return merged;
}

function parseInlineInto(input: string, base: InlineStyle, out: InlineChunk[]): void {
  let index = 0;
  let buffer = "";
  const flush = () => {
    if (buffer) {
      out.push({ text: buffer, style: { ...base } });
      buffer = "";
    }
  };

  while (index < input.length) {
    if (input.startsWith("**", index) || input.startsWith("__", index)) {
      const marker = input.slice(index, index + 2);
      const end = input.indexOf(marker, index + 2);
      if (end > index + 2) {
        flush();
        parseInlineInto(input.slice(index + 2, end), { ...base, bold: true }, out);
        index = end + 2;
        continue;
      }
    }

    if (input.startsWith("~~", index)) {
      const end = input.indexOf("~~", index + 2);
      if (end > index + 2) {
        flush();
        parseInlineInto(input.slice(index + 2, end), { ...base, strikethrough: true }, out);
        index = end + 2;
        continue;
      }
    }

    const ch = input[index]!;
    if (ch === "`") {
      const end = input.indexOf("`", index + 1);
      if (end > index + 1) {
        flush();
        out.push({
          text: input.slice(index + 1, end),
          style: { ...base, code: true },
        });
        index = end + 1;
        continue;
      }
    }

    if (ch === "[") {
      const match = /^\[([^\]]+)\]\(((?:[^()\s]|\([^()]*\))+)\)/.exec(input.slice(index));
      if (match) {
        flush();
        const label = match[1] ?? "";
        const url = match[2] ?? "";
        const safe = isSafeLinkUrl(url);
        parseInlineInto(label, safe ? { ...base, link: url } : base, out);
        index += match[0].length;
        continue;
      }
    }

    if (ch === "*" || ch === "_") {
      const end = input.indexOf(ch, index + 1);
      if (end > index + 1) {
        const prev = input[index - 1];
        const next = input[end + 1];
        const boundaryOk =
          ch === "*" || (!isWordChar(prev) && (!next || !isWordChar(next)));
        if (boundaryOk) {
          flush();
          parseInlineInto(input.slice(index + 1, end), { ...base, italic: true }, out);
          index = end + 1;
          continue;
        }
      }
    }

    buffer += ch;
    index += 1;
  }
  flush();
}

function parseInline(input: string): { text: string; chunks: InlineChunk[] } {
  const out: InlineChunk[] = [];
  parseInlineInto(input, {}, out);
  const chunks = mergeChunks(out);
  return { text: chunks.map((chunk) => chunk.text).join(""), chunks };
}

function parseLines(markdown: string): ParsedLine[] {
  const normalized = String(markdown ?? "").replace(/\r\n?/g, "\n");
  const rawLines = normalized.split("\n");
  if (rawLines.length > 1 && rawLines[rawLines.length - 1] === "") {
    rawLines.pop();
  }

  const lines: ParsedLine[] = [];
  let inCodeBlock = false;

  for (const rawLine of rawLines) {
    if (/^\s*```/.test(rawLine)) {
      inCodeBlock = !inCodeBlock;
      continue;
    }

    if (inCodeBlock) {
      lines.push({
        text: rawLine,
        kind: "code",
        chunks: [{ text: rawLine, style: {} }],
      });
      continue;
    }

    const heading = /^(#{1,6})[ \t]+(.*)$/.exec(rawLine);
    if (heading) {
      const level = heading[1]!.length;
      const body = heading[2] ?? "";
      const inline = parseInline(body);
      lines.push({
        text: inline.text,
        kind: "heading",
        headingLevel: level,
        chunks: inline.chunks,
      });
      continue;
    }

    const todo = /^\s*[-*+]\s+\[([ xX])\]\s?(.*)$/.exec(rawLine);
    if (todo) {
      const inline = parseInline(todo[2] ?? "");
      lines.push({
        text: inline.text,
        kind: "todo",
        chunks: inline.chunks,
      });
      continue;
    }

    const bullet = /^\s*[-*+]\s+(.*)$/.exec(rawLine);
    if (bullet) {
      const inline = parseInline(bullet[1] ?? "");
      lines.push({
        text: inline.text,
        kind: "bullet",
        chunks: inline.chunks,
      });
      continue;
    }

    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(rawLine);
    if (numbered) {
      const inline = parseInline(numbered[1] ?? "");
      lines.push({
        text: inline.text,
        kind: "numbered",
        chunks: inline.chunks,
      });
      continue;
    }

    const quote = /^\s*>\s?(.*)$/.exec(rawLine);
    if (quote) {
      const inline = parseInline(quote[1] ?? "");
      lines.push({
        text: inline.text,
        kind: "quote",
        chunks: inline.chunks,
      });
      continue;
    }

    const inline = parseInline(rawLine);
    lines.push({
      text: inline.text,
      kind: "normal",
      chunks: inline.chunks,
    });
  }

  return lines;
}

function validRange(startIndex: number, endIndex: number): boolean {
  return startIndex >= 1 && endIndex > startIndex;
}

function pushUpdateTextStyle(
  requests: Array<Record<string, unknown>>,
  startIndex: number,
  endIndex: number,
  textStyle: Record<string, unknown>,
  fields: string,
): void {
  if (!validRange(startIndex, endIndex)) return;
  requests.push({
    updateTextStyle: {
      range: { startIndex, endIndex },
      textStyle,
      fields,
    },
  });
}

function pushUpdateParagraphStyle(
  requests: Array<Record<string, unknown>>,
  startIndex: number,
  endIndex: number,
  paragraphStyle: Record<string, unknown>,
  fields: string,
): void {
  if (!validRange(startIndex, endIndex)) return;
  requests.push({
    updateParagraphStyle: {
      range: { startIndex, endIndex },
      paragraphStyle,
      fields,
    },
  });
}

function buildStyledRequests(
  parsedLines: ParsedLine[],
  cursorStart: number,
): Array<Record<string, unknown>> {
  interface StyledLine extends ParsedLine {
    startIndex: number;
    textEndIndex: number;
    endIndex: number;
  }

  let cursor = cursorStart;
  const styledLines: StyledLine[] = [];
  for (const line of parsedLines) {
    const startIndex = cursor;
    const textEndIndex = startIndex + line.text.length;
    const endIndex = textEndIndex + 1;
    styledLines.push({ ...line, startIndex, textEndIndex, endIndex });
    cursor = endIndex;
  }

  const requests: Array<Record<string, unknown>> = [];
  const bulletRequests: Array<Record<string, unknown>> = [];

  for (const line of styledLines) {
    if (line.kind === "heading" && line.headingLevel) {
      pushUpdateParagraphStyle(
        requests,
        line.startIndex,
        line.endIndex,
        { namedStyleType: `HEADING_${line.headingLevel}` },
        "namedStyleType",
      );
    } else if (line.kind === "quote") {
      pushUpdateParagraphStyle(
        requests,
        line.startIndex,
        line.endIndex,
        {
          namedStyleType: "NORMAL_TEXT",
          indentStart: { magnitude: 24, unit: "PT" },
        },
        "namedStyleType,indentStart",
      );
      pushUpdateTextStyle(
        requests,
        line.startIndex,
        line.textEndIndex,
        {
          italic: true,
          foregroundColor: {
            color: {
              rgbColor: { red: 0.3725, green: 0.3922, blue: 0.4078 },
            },
          },
        },
        "italic,foregroundColor",
      );
    } else {
      pushUpdateParagraphStyle(
        requests,
        line.startIndex,
        line.endIndex,
        { namedStyleType: "NORMAL_TEXT" },
        "namedStyleType",
      );
      if (line.kind === "code") {
        pushUpdateTextStyle(
          requests,
          line.startIndex,
          line.textEndIndex,
          { weightedFontFamily: { fontFamily: "Roboto Mono" } },
          "weightedFontFamily",
        );
      }
      if (line.kind === "bullet") {
        bulletRequests.push({
          createParagraphBullets: {
            range: { startIndex: line.startIndex, endIndex: line.endIndex },
            bulletPreset: "BULLET_DISC_CIRCLE_SQUARE",
          },
        });
      } else if (line.kind === "numbered") {
        bulletRequests.push({
          createParagraphBullets: {
            range: { startIndex: line.startIndex, endIndex: line.endIndex },
            bulletPreset: "NUMBERED_DECIMAL_ALPHA_ROMAN",
          },
        });
      } else if (line.kind === "todo") {
        bulletRequests.push({
          createParagraphBullets: {
            range: { startIndex: line.startIndex, endIndex: line.endIndex },
            bulletPreset: "BULLET_CHECKBOX",
          },
        });
      }
    }

    let offset = 0;
    for (const chunk of line.chunks) {
      const chunkStart = line.startIndex + offset;
      const chunkEnd = chunkStart + chunk.text.length;
      offset += chunk.text.length;
      if (!chunk.text) continue;

      const { bold, italic, strikethrough, code, link } = chunk.style;
      const textStyle: Record<string, unknown> = {};
      const fields: string[] = [];
      if (bold) {
        textStyle.bold = true;
        fields.push("bold");
      }
      if (italic) {
        textStyle.italic = true;
        fields.push("italic");
      }
      if (strikethrough) {
        textStyle.strikethrough = true;
        fields.push("strikethrough");
      }
      if (code) {
        textStyle.weightedFontFamily = { fontFamily: "Roboto Mono" };
        fields.push("weightedFontFamily");
      }
      if (link) {
        textStyle.link = { url: link };
        fields.push("link");
      }
      if (fields.length > 0) {
        pushUpdateTextStyle(
          requests,
          chunkStart,
          chunkEnd,
          textStyle,
          fields.join(","),
        );
      }
    }
  }

  requests.push(...bulletRequests);
  return requests;
}

export function buildMarkdownToDocsRequests(
  markdown: string,
  existingEndIndex: number,
): Array<Record<string, unknown>> {
  const requests: Array<Record<string, unknown>> = [];
  if (existingEndIndex > 2) {
    const endIndex = existingEndIndex - 1;
    if (validRange(1, endIndex)) {
      requests.push({
        deleteContentRange: {
          range: { startIndex: 1, endIndex },
        },
      });
    }
  }

  const normalized = String(markdown ?? "");
  if (normalized.length === 0) {
    return requests;
  }

  const parsedLines = parseLines(normalized);
  if (parsedLines.length === 0) {
    return requests;
  }

  const fullText = parsedLines.map((line) => line.text).join("\n");
  if (fullText.length > 0) {
    requests.push({
      insertText: {
        location: { index: 1 },
        text: fullText,
      },
    });
  }

  requests.push(...buildStyledRequests(parsedLines, 1));
  return requests;
}

export function buildMarkdownToDocsAppendRequests(
  markdown: string,
  existingEndIndex: number,
): Array<Record<string, unknown>> {
  const normalized = String(markdown ?? "");
  if (normalized.length === 0) {
    return [];
  }
  if (existingEndIndex <= 2) {
    return buildMarkdownToDocsRequests(normalized, 1);
  }

  const parsedLines = parseLines(normalized);
  if (parsedLines.length === 0) {
    return [];
  }

  const fullText = parsedLines.map((line) => line.text).join("\n");
  const requests: Array<Record<string, unknown>> = [];
  requests.push({
    insertText: {
      location: { index: existingEndIndex - 1 },
      text: `\n${fullText}`,
    },
  });
  requests.push(...buildStyledRequests(parsedLines, existingEndIndex));
  return requests;
}
