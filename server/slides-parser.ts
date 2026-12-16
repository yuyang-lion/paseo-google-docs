import type { SlidePage } from "../shared/rpc";

export const SLIDES_ENABLE_URL =
  "https://console.developers.google.com/apis/api/slides.googleapis.com/overview";

export interface RawSlidesTextElement {
  textRun?: { content?: string };
}

export interface RawSlidesShape {
  shapeType?: string;
  placeholder?: { type?: string; placeholderType?: string; index?: number };
  text?: { textElements?: RawSlidesTextElement[] };
}

export interface RawSlidesPageElement {
  objectId?: string;
  shape?: RawSlidesShape;
}

export interface RawSlidesPage {
  objectId?: string;
  pageElements?: RawSlidesPageElement[];
  slideProperties?: {
    notesPage?: {
      notesProperties?: { speakerNotesObjectId?: string };
      pageElements?: RawSlidesPageElement[];
    };
  };
}

export interface RawPresentation {
  presentationId?: string;
  title?: string;
  slides?: RawSlidesPage[];
}

export function extractSlideTextElements(textElements?: RawSlidesTextElement[]): string {
  return (textElements ?? []).map((item) => item.textRun?.content ?? "").join("");
}

export function normalizeSlideText(text: string): string {
  return String(text ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/\n+$/g, "")
    .trim();
}

function slideElementText(element: RawSlidesPageElement): string {
  return extractSlideTextElements(element.shape?.text?.textElements ?? []);
}

function slidePlaceholderType(shape?: RawSlidesShape): string {
  return String(shape?.placeholder?.type ?? shape?.placeholder?.placeholderType ?? "")
    .trim()
    .toUpperCase();
}

export function parsePresentationSlides(rawPresentation: RawPresentation): SlidePage[] {
  const rawSlides = rawPresentation.slides ?? [];
  return rawSlides.map((slide, index) => {
    const shapes = (slide.pageElements ?? [])
      .filter((element) => Boolean(element.objectId) && Boolean(element.shape))
      .map((element) => ({
        objectId: element.objectId as string,
        text: slideElementText(element),
        placeholderType: slidePlaceholderType(element.shape),
      }));

    let titleShape =
      shapes.find(
        (shape) =>
          shape.placeholderType === "TITLE" || shape.placeholderType === "CENTERED_TITLE",
      ) ?? null;
    let remaining = shapes.filter((shape) => shape !== titleShape);
    if (!titleShape && remaining.length > 0) {
      titleShape = remaining[0] ?? null;
      remaining = remaining.slice(1);
    }

    const bodyShapes = remaining;
    const bodyShape =
      bodyShapes.find((shape) => normalizeSlideText(shape.text).length > 0) ??
      bodyShapes.find(
        (shape) => shape.placeholderType === "BODY" || shape.placeholderType === "SUBTITLE",
      ) ??
      bodyShapes[0] ??
      null;

    const notesPage = slide.slideProperties?.notesPage;
    const notesElements = notesPage?.pageElements ?? [];
    const speakerNotes = normalizeSlideText(
      notesElements.map((element) => slideElementText(element)).join("\n"),
    );
    const notesBodyPlaceholder = notesElements.find(
      (element) =>
        Boolean(element.objectId) &&
        slidePlaceholderType(element.shape) === "BODY",
    );
    const notesObjectId =
      notesPage?.notesProperties?.speakerNotesObjectId ??
      notesBodyPlaceholder?.objectId ??
      null;

    return {
      slideId: slide.objectId ?? `slide-${index + 1}`,
      pageNumber: index + 1,
      title: titleShape ? normalizeSlideText(titleShape.text) : "",
      body: bodyShapes
        .map((shape) => normalizeSlideText(shape.text))
        .filter((text) => text.length > 0)
        .join("\n\n"),
      speakerNotes,
      titleObjectId: titleShape?.objectId ?? null,
      bodyObjectId: bodyShape?.objectId ?? null,
      ...(notesObjectId ? { notesObjectId } : {}),
    };
  });
}

export function extractSlidesEnableUrl(message: string): string {
  const match = message.match(/https:\/\/console\.[^\s"'<>]+/i);
  return match?.[0] ?? SLIDES_ENABLE_URL;
}

export function splitSlidesExportText(text: string): string[] {
  const formFeedPages = text
    .split(/\f+/)
    .map((page) => page.trim())
    .filter(Boolean);
  if (formFeedPages.length > 1) return formFeedPages;
  const blankLinePages = text
    .split(/\n\s*\n+/)
    .map((page) => page.trim())
    .filter(Boolean);
  if (blankLinePages.length > 1) return blankLinePages;
  return text.trim() ? [text.trim()] : [];
}

export function getShapeTextById(slide: RawSlidesPage, objectId: string | null): string {
  if (!objectId) return "";
  const element = (slide.pageElements ?? []).find((item) => item.objectId === objectId);
  if (!element?.shape) return "";
  return extractSlideTextElements(element.shape.text?.textElements ?? []);
}

export function createSlideTextBoxRequest(
  slideId: string,
  objectId: string,
  box: { x: number; y: number; width: number; height: number },
): Record<string, unknown> {
  return {
    createShape: {
      objectId,
      shapeType: "TEXT_BOX",
      elementProperties: {
        pageObjectId: slideId,
        size: {
          width: { magnitude: box.width, unit: "EMU" },
          height: { magnitude: box.height, unit: "EMU" },
        },
        transform: {
          scaleX: 1,
          scaleY: 1,
          translateX: box.x,
          translateY: box.y,
          unit: "EMU",
        },
      },
    },
  };
}

export function newSlideObjectId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function computeSlideInsertionIndex(fromIndex: number, toIndex: number): number {
  if (toIndex > fromIndex) {
    return toIndex + 1;
  }
  return Math.max(0, toIndex);
}
