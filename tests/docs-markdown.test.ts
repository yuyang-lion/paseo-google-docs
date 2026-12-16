import { describe, expect, it } from "vitest";
import {
  buildMarkdownToDocsAppendRequests,
  buildMarkdownToDocsRequests,
} from "../server/docs-markdown";
import { inspectDocRichContent, type RawGoogleDoc } from "../server/docs-parser";

type Req = Record<string, unknown>;

function assertAllRangeIndicesValid(requests: Req[]): void {
  const visit = (value: unknown): void => {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    const obj = value as Record<string, unknown>;
    if (typeof obj.startIndex === "number" && typeof obj.endIndex === "number") {
      expect(obj.startIndex).toBeGreaterThanOrEqual(1);
      expect(obj.endIndex).toBeGreaterThan(obj.startIndex);
    }
    Object.values(obj).forEach(visit);
  };
  visit(requests);
}

function findTextStyle(requests: Req[], predicate: (style: Record<string, unknown>) => boolean): Req | undefined {
  return requests.find((req) => {
    const update = req.updateTextStyle as { textStyle?: Record<string, unknown> } | undefined;
    return Boolean(update?.textStyle && predicate(update.textStyle));
  });
}

describe("buildMarkdownToDocsRequests", () => {
  it("deletes existing content only when existingEndIndex > 2", () => {
    const withDelete = buildMarkdownToDocsRequests("# Hi", 10);
    expect(withDelete[0]).toEqual({
      deleteContentRange: { range: { startIndex: 1, endIndex: 9 } },
    });
    expect(withDelete[1]).toEqual({
      insertText: { location: { index: 1 }, text: "Hi" },
    });

    const noDelete = buildMarkdownToDocsRequests("Hello", 2);
    expect(noDelete[0]).toEqual({
      insertText: { location: { index: 1 }, text: "Hello" },
    });

    const empty = buildMarkdownToDocsRequests("", 8);
    expect(empty).toEqual([
      { deleteContentRange: { range: { startIndex: 1, endIndex: 7 } } },
    ]);
  });

  it("maps H1-H6 headings and explicitly sets normal paragraphs to NORMAL_TEXT", () => {
    const markdown = [
      "# H1",
      "## H2",
      "### H3",
      "#### H4",
      "##### H5",
      "###### H6",
      "Normal paragraph",
    ].join("\n");
    const requests = buildMarkdownToDocsRequests(markdown, 1);
    const insert = requests.find((req) => "insertText" in req) as {
      insertText: { text: string };
    };
    expect(insert.insertText.text).toBe("H1\nH2\nH3\nH4\nH5\nH6\nNormal paragraph");

    const paragraphStyles = requests
      .filter((req) => "updateParagraphStyle" in req)
      .map(
        (req) =>
          (req.updateParagraphStyle as {
            paragraphStyle: { namedStyleType?: string };
          }).paragraphStyle.namedStyleType,
      );
    for (let level = 1; level <= 6; level += 1) {
      expect(paragraphStyles).toContain(`HEADING_${level}`);
    }
    expect(paragraphStyles).toContain("NORMAL_TEXT");
    assertAllRangeIndicesValid(requests);
  });

  it("builds inline bold, italic, strikethrough, code and link styles", () => {
    const markdown =
      "**bold** *italic* ~~strike~~ `code` [link](https://example.com)";
    const requests = buildMarkdownToDocsRequests(markdown, 1);
    const insert = requests.find((req) => "insertText" in req) as {
      insertText: { text: string };
    };
    expect(insert.insertText.text).toBe("bold italic strike code link");

    expect(findTextStyle(requests, (s) => s.bold === true)).toBeTruthy();
    expect(findTextStyle(requests, (s) => s.italic === true)).toBeTruthy();
    expect(findTextStyle(requests, (s) => s.strikethrough === true)).toBeTruthy();
    expect(findTextStyle(requests, (s) => (s.weightedFontFamily as { fontFamily?: string } | undefined)?.fontFamily === "Roboto Mono")).toBeTruthy();
    const linkReq = findTextStyle(requests, (s) => Boolean(s.link));
    expect(linkReq).toBeTruthy();
    const linkStyle = linkReq!.updateTextStyle as {
      range: { startIndex: number; endIndex: number };
      textStyle: { link: { url: string } };
      fields: string;
    };
    expect(linkStyle.textStyle.link.url).toBe("https://example.com");
    expect(linkStyle.fields).toContain("link");
    expect(linkStyle.range).toEqual({ startIndex: 25, endIndex: 29 });
    assertAllRangeIndicesValid(requests);
  });

  it("filters dangerous javascript/data links while keeping http, https and mailto", () => {
    const markdown = [
      "[safe](https://ok.test/a_(b))",
      "[mail](mailto:team@example.com)",
      "[danger](javascript:alert(1))",
      "[data](data:text/html,<script>alert(1)</script>)",
    ].join("\n");
    const requests = buildMarkdownToDocsRequests(markdown, 1);
    const insert = requests.find((req) => "insertText" in req) as {
      insertText: { text: string };
    };
    expect(insert.insertText.text).toBe("safe\nmail\ndanger\ndata");

    const linkUrls = requests
      .map(
        (req) =>
          (req.updateTextStyle as { textStyle?: { link?: { url?: string } } } | undefined)
            ?.textStyle?.link?.url,
      )
      .filter(Boolean);
    expect(linkUrls).toEqual(["https://ok.test/a_(b)", "mailto:team@example.com"]);
    expect(JSON.stringify(requests)).not.toContain("javascript:");
    expect(JSON.stringify(requests)).not.toContain("data:text/html");
    assertAllRangeIndicesValid(requests);
  });

  it("computes UTF-16 indices correctly for emoji and Chinese characters", () => {
    const requests = buildMarkdownToDocsRequests("😀 **中文**", 1);
    const insert = requests.find((req) => "insertText" in req) as {
      insertText: { text: string };
    };
    expect(insert.insertText.text).toBe("😀 中文");
    const boldReq = findTextStyle(requests, (s) => s.bold === true) as {
      updateTextStyle: { range: { startIndex: number; endIndex: number } };
    };
    expect(boldReq.updateTextStyle.range).toEqual({ startIndex: 4, endIndex: 6 });
    assertAllRangeIndicesValid(requests);
  });

  it("maps lists, todos, quotes and fenced code blocks", () => {
    const markdown = [
      "- item a",
      "* item b",
      "+ item c",
      "1. first",
      "- [ ] todo",
      "- [x] done",
      "> quote",
      "```",
      "const x = 1;",
      "```",
    ].join("\n");
    const requests = buildMarkdownToDocsRequests(markdown, 1);
    const insert = requests.find((req) => "insertText" in req) as {
      insertText: { text: string };
    };
    expect(insert.insertText.text).toBe(
      "item a\nitem b\nitem c\nfirst\ntodo\ndone\nquote\nconst x = 1;",
    );
    expect(insert.insertText.text).not.toContain("```");

    const bulletPresets = requests
      .map(
        (req) =>
          (req.createParagraphBullets as { bulletPreset?: string } | undefined)
            ?.bulletPreset,
      )
      .filter(Boolean);
    expect(bulletPresets.filter((p) => p === "BULLET_DISC_CIRCLE_SQUARE")).toHaveLength(3);
    expect(bulletPresets.filter((p) => p === "NUMBERED_DECIMAL_ALPHA_ROMAN")).toHaveLength(1);
    expect(bulletPresets.filter((p) => p === "BULLET_CHECKBOX")).toHaveLength(2);

    const quoteParagraph = requests.find(
      (req) =>
        "updateParagraphStyle" in req &&
        Boolean(
          (req.updateParagraphStyle as { paragraphStyle?: { indentStart?: unknown } })
            .paragraphStyle?.indentStart,
        ),
    ) as
      | {
          updateParagraphStyle: {
            paragraphStyle: { indentStart: { magnitude: number; unit: string } };
          };
        }
      | undefined;
    expect(quoteParagraph?.updateParagraphStyle.paragraphStyle.indentStart).toEqual({
      magnitude: 24,
      unit: "PT",
    });
    const quoteText = requests.find(
      (req) =>
        "updateTextStyle" in req &&
        (req.updateTextStyle as { textStyle?: { italic?: boolean; foregroundColor?: unknown } })
          .textStyle?.italic === true &&
        Boolean(
          (req.updateTextStyle as { textStyle?: { foregroundColor?: unknown } })
            .textStyle?.foregroundColor,
        ),
    );
    expect(quoteText).toBeTruthy();

    const monoReq = findTextStyle(
      requests,
      (s) => (s.weightedFontFamily as { fontFamily?: string } | undefined)?.fontFamily === "Roboto Mono",
    );
    expect(monoReq).toBeTruthy();
    assertAllRangeIndicesValid(requests);
  });
});

describe("inspectDocRichContent", () => {
  it("detects images, tables (including nested), equations and other rich elements", () => {
    const doc: RawGoogleDoc = {
      body: {
        content: [
          { paragraph: { elements: [{ textRun: { content: "plain" } }] } },
          {
            paragraph: {
              elements: [
                { inlineObjectElement: { inlineObjectId: "img-1" } },
                { equation: {} },
                { footnoteReference: {} },
                { person: {} },
                { richLink: {} },
                { dateElement: {} },
              ],
            },
          },
          {
            table: {
              tableRows: [
                {
                  tableCells: [
                    {
                      content: [
                        {
                          paragraph: {
                            elements: [{ inlineObjectElement: { inlineObjectId: "img-2" } }],
                          },
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          },
          { tableOfContents: {} },
        ],
      },
      inlineObjects: { "img-1": {}, "img-2": {} },
      positionedObjects: { floating: {} },
    };
    const summary = inspectDocRichContent(doc);
    expect(summary.hasRichElements).toBe(true);
    expect(summary.imageCount).toBe(2);
    expect(summary.tableCount).toBe(1);
    expect(summary.equationCount).toBe(1);
    expect(summary.otherRichCount).toBe(6);
  });

  it("reports clean documents and falls back to inlineObjects map keys", () => {
    const clean: RawGoogleDoc = {
      body: {
        content: [{ paragraph: { elements: [{ textRun: { content: "Hello\n" } }] } }],
      },
    };
    expect(inspectDocRichContent(clean)).toEqual({
      hasRichElements: false,
      imageCount: 0,
      tableCount: 0,
      equationCount: 0,
      otherRichCount: 0,
    });

    const mapOnly: RawGoogleDoc = { inlineObjects: { a: {}, b: {} } };
    const summary = inspectDocRichContent(mapOnly);
    expect(summary.imageCount).toBe(2);
    expect(summary.hasRichElements).toBe(true);
  });
});

describe("buildMarkdownToDocsAppendRequests", () => {
  it("returns [] for empty markdown and delegates to buildMarkdownToDocsRequests for empty docs", () => {
    expect(buildMarkdownToDocsAppendRequests("", 20)).toEqual([]);
    expect(buildMarkdownToDocsAppendRequests("", 1)).toEqual([]);

    const emptyDoc = buildMarkdownToDocsAppendRequests("# Hi", 2);
    expect(emptyDoc).toEqual(buildMarkdownToDocsRequests("# Hi", 1));
    expect(JSON.stringify(emptyDoc)).not.toContain("deleteContentRange");
    expect(emptyDoc[0]).toEqual({
      insertText: { location: { index: 1 }, text: "Hi" },
    });
  });

  it("appends with a leading newline at existingEndIndex - 1 and never emits deleteContentRange", () => {
    const existingEndIndex = 10;
    const markdown = "# Head\n\n- item\n**bold** [link](https://example.com)";
    const requests = buildMarkdownToDocsAppendRequests(markdown, existingEndIndex);

    expect(JSON.stringify(requests)).not.toContain("deleteContentRange");
    expect(requests[0]).toEqual({
      insertText: {
        location: { index: existingEndIndex - 1 },
        text: "\nHead\n\nitem\nbold link",
      },
    });

    // Every range starts at or after the existing document end.
    const visit = (value: unknown): void => {
      if (!value || typeof value !== "object") return;
      if (Array.isArray(value)) {
        value.forEach(visit);
        return;
      }
      const obj = value as Record<string, unknown>;
      if (typeof obj.startIndex === "number" && typeof obj.endIndex === "number") {
        expect(obj.startIndex).toBeGreaterThanOrEqual(existingEndIndex);
        expect(obj.endIndex).toBeGreaterThan(obj.startIndex);
      }
      Object.values(obj).forEach(visit);
    };
    visit(requests);

    const heading = requests.find(
      (req) =>
        "updateParagraphStyle" in req &&
        (req.updateParagraphStyle as { paragraphStyle?: { namedStyleType?: string } })
          .paragraphStyle?.namedStyleType === "HEADING_1",
    ) as
      | {
          updateParagraphStyle: {
            range: { startIndex: number; endIndex: number };
          };
        }
      | undefined;
    expect(heading?.updateParagraphStyle.range).toEqual({
      startIndex: 10,
      endIndex: 15,
    });

    const link = requests.find(
      (req) =>
        "updateTextStyle" in req &&
        Boolean(
          (req.updateTextStyle as { textStyle?: { link?: { url?: string } } }).textStyle?.link
            ?.url,
        ),
    ) as
      | {
          updateTextStyle: {
            range: { startIndex: number; endIndex: number };
            textStyle: { link: { url: string } };
          };
        }
      | undefined;
    expect(link?.updateTextStyle.textStyle.link.url).toBe("https://example.com");
    expect(link?.updateTextStyle.range).toEqual({ startIndex: 26, endIndex: 30 });

    const bullet = requests.find((req) => "createParagraphBullets" in req) as
      | {
          createParagraphBullets: {
            range: { startIndex: number; endIndex: number };
            bulletPreset: string;
          };
        }
      | undefined;
    expect(bullet?.createParagraphBullets.range).toEqual({
      startIndex: 16,
      endIndex: 21,
    });
  });

  it("uses the same inline/block styling logic as full writes and filters unsafe links", () => {
    const requests = buildMarkdownToDocsAppendRequests(
      "## Title\n> quote\n`code` [bad](javascript:alert(1))",
      7,
    );
    expect(JSON.stringify(requests)).not.toContain("javascript:");
    const insert = requests[0] as { insertText: { location: { index: number }; text: string } };
    expect(insert.insertText.location.index).toBe(6);
    expect(insert.insertText.text).toBe("\nTitle\nquote\ncode bad");
    const namedStyles = requests
      .map(
        (req) =>
          (req.updateParagraphStyle as { paragraphStyle?: { namedStyleType?: string } } | undefined)
            ?.paragraphStyle?.namedStyleType,
      )
      .filter(Boolean);
    expect(namedStyles).toContain("HEADING_2");
    expect(namedStyles).toContain("NORMAL_TEXT");
    const mono = findTextStyle(
      requests,
      (style) =>
        (style.weightedFontFamily as { fontFamily?: string } | undefined)?.fontFamily ===
        "Roboto Mono",
    );
    expect(mono).toBeTruthy();
    assertAllRangeIndicesValid(requests);
  });
});
