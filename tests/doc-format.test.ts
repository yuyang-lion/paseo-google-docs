import { describe, expect, it } from "vitest";
import { applyDocFormatSnippet } from "../client/doc-format";

describe("applyDocFormatSnippet", () => {
  it("wraps selected text with bold and italic markers", () => {
    const bold = applyDocFormatSnippet("hello world", "bold", { start: 6, end: 11 });
    expect(bold.content).toBe("hello **world**");
    expect(bold.selection).toEqual({ start: 8, end: 13 });

    const italic = applyDocFormatSnippet("ab", "italic", { start: 1, end: 1 });
    expect(italic.content).toBe("a**b");
    expect(italic.selection).toEqual({ start: 2, end: 2 });
  });

  it("toggles heading, list, checklist and quote line prefixes", () => {
    const h2 = applyDocFormatSnippet("Title\nBody", "h2", { start: 8, end: 8 });
    expect(h2.content).toBe("Title\n## Body");
    const h2Removed = applyDocFormatSnippet(h2.content, "h2", h2.selection);
    expect(h2Removed.content).toBe("Title\nBody");

    expect(applyDocFormatSnippet("Item", "bulletList").content).toBe("- Item");
    expect(applyDocFormatSnippet("Step", "numberedList").content).toBe("1. Step");
    expect(applyDocFormatSnippet("Task", "checklist").content).toBe("- [ ] Task");
    expect(applyDocFormatSnippet("Quote", "quote").content).toBe("> Quote");

    const replaced = applyDocFormatSnippet("# Title", "h3");
    expect(replaced.content).toBe("### Title");
  });

  it("inserts table, divider and code block snippets at the cursor", () => {
    const table = applyDocFormatSnippet("Intro", "table", { start: 5, end: 5 });
    expect(table.content).toContain("| --- | --- | --- |");
    expect(table.selection.start).toBe(table.content.length);

    const divider = applyDocFormatSnippet("A", "divider", { start: 1, end: 1 });
    expect(divider.content).toBe("A\n---\n");

    const code = applyDocFormatSnippet("const x = 1;", "codeBlock", { start: 0, end: 12 });
    expect(code.content).toContain("```\nconst x = 1;\n```");
    expect(code.selection).toEqual({ start: 5, end: 17 });

    const emptyCode = applyDocFormatSnippet("", "codeBlock");
    expect(emptyCode.content).toBe("\n```\n\n```\n");
    expect(emptyCode.selection).toEqual({ start: 5, end: 5 });
  });

  it("clamps out-of-range and reversed selections safely", () => {
    const result = applyDocFormatSnippet("abc", "bold", { start: 99, end: -5 });
    expect(result.content).toBe("**abc**");
  });
});
