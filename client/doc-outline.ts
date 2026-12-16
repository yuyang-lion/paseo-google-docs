export interface DocHeadingItem {
  level: number;
  text: string;
  line: number;
  offset: number;
}

export function extractMarkdownHeadings(content: string): DocHeadingItem[] {
  const text = String(content ?? "");
  const lines = text.split("\n");
  const headings: DocHeadingItem[] = [];
  let offset = 0;
  let inCodeBlock = false;

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i] ?? "";
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    if (/^\s*```/.test(line)) {
      inCodeBlock = !inCodeBlock;
      offset += rawLine.length + 1;
      continue;
    }
    if (!inCodeBlock) {
      const match = /^(#{1,6})[ \t]+(.*)$/.exec(line);
      if (match) {
        headings.push({
          level: match[1]!.length,
          text: (match[2] ?? "").trim(),
          line: i + 1,
          offset,
        });
      }
    }
    offset += rawLine.length + 1;
  }

  return headings;
}

export interface TextMatch {
  start: number;
  end: number;
}

export function findTextMatches(
  content: string,
  query: string,
  caseSensitive = false,
): TextMatch[] {
  const safeContent = String(content ?? "");
  const safeQuery = String(query ?? "");
  if (safeQuery.length === 0) return [];
  const haystack = caseSensitive ? safeContent : safeContent.toLowerCase();
  const needle = caseSensitive ? safeQuery : safeQuery.toLowerCase();
  if (needle.length === 0) return [];

  const matches: TextMatch[] = [];
  let index = 0;
  while (index <= haystack.length - needle.length) {
    const found = haystack.indexOf(needle, index);
    if (found < 0) break;
    matches.push({ start: found, end: found + needle.length });
    index = found + needle.length;
  }
  return matches;
}

export function replaceMatchAt(
  content: string,
  match: TextMatch,
  replacement: string,
): string {
  const safeContent = String(content ?? "");
  const safeReplacement = String(replacement ?? "");
  return safeContent.slice(0, match.start) + safeReplacement + safeContent.slice(match.end);
}

export function replaceAllMatches(
  content: string,
  query: string,
  replacement: string,
  caseSensitive = false,
): { content: string; count: number } {
  const safeContent = String(content ?? "");
  const matches = findTextMatches(safeContent, query, caseSensitive);
  if (matches.length === 0) return { content: safeContent, count: 0 };
  const safeReplacement = String(replacement ?? "");
  let result = "";
  let cursor = 0;
  for (const match of matches) {
    result += safeContent.slice(cursor, match.start) + safeReplacement;
    cursor = match.end;
  }
  result += safeContent.slice(cursor);
  return { content: result, count: matches.length };
}
