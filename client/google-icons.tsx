import { createElement, type ReactElement } from "react";
import { Platform, Text, View } from "react-native";
import type { FileKind } from "../shared/rpc";

const h = createElement as unknown as (
  type: string,
  props: Record<string, unknown>,
  ...children: unknown[]
) => ReactElement;

const isWeb = Platform.OS === "web";

export type GoogleNavIconName =
  | "my-drive"
  | "shared"
  | "recent"
  | "starred"
  | "trash"
  | "search"
  | "refresh"
  | "list"
  | "grid"
  | "people"
  | "more"
  | "cloud"
  | "menu"
  | "external";

function Svg({
  width,
  height,
  viewBox = "0 0 24 24",
  children,
}: {
  width: number;
  height: number;
  viewBox?: string;
  children: unknown[];
}) {
  return h(
    "svg",
    {
      width,
      height,
      viewBox,
      "aria-hidden": "true",
      style: { display: "block", flexShrink: 0 },
    },
    ...children,
  );
}

export function GoogleDriveLogo({ size = 28 }: { size?: number }) {
  if (!isWeb) {
    return (
      <View
        style={{
          width: size,
          height: size,
          borderRadius: 7,
          backgroundColor: "#E8F0FE",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Text style={{ fontSize: size * 0.55, fontWeight: "700", color: "#2684FC" }}>▲</Text>
      </View>
    );
  }
  const width = size;
  const height = Math.round((size * 25) / 28);
  return (
    <Svg width={width} height={height} viewBox="0 0 87.3 78">
      {[
        h("path", {
          fill: "#0066da",
          d: "m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8h-27.5c0 1.55.4 3.1 1.2 4.5z",
        }),
        h("path", {
          fill: "#00ac47",
          d: "m43.65 25-13.75-23.8c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44a9.06 9.06 0 0 0-1.2 4.5h27.5z",
        }),
        h("path", {
          fill: "#ea4335",
          d: "m73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5h-27.502l5.852 11.5z",
        }),
        h("path", {
          fill: "#00832d",
          d: "m43.65 25 13.75-23.8c-1.35-.8-2.9-1.2-4.5-1.2h-18.5c-1.6 0-3.15.45-4.5 1.2z",
        }),
        h("path", {
          fill: "#2684fc",
          d: "m59.8 53h-32.3l-13.75 23.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z",
        }),
        h("path", {
          fill: "#ffba00",
          d: "m73.4 26.5-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3l-13.75 23.8 16.4 28h27.45c0-1.55-.4-3.1-1.2-4.5z",
        }),
      ]}
    </Svg>
  );
}

export function GooglePlusIcon({ size = 20 }: { size?: number }) {
  if (!isWeb) {
    return (
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size * 0.3,
          backgroundColor: "#E8F0FE",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Text style={{ fontSize: size * 0.72, fontWeight: "700", color: "#1A73E8", lineHeight: size }}>
          +
        </Text>
      </View>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 20 20">
      {[
        h("rect", { x: 2, y: 8, width: 8, height: 4, rx: 2, fill: "#4285F4" }),
        h("rect", { x: 10, y: 8, width: 8, height: 4, rx: 2, fill: "#FBBC05" }),
        h("rect", { x: 8, y: 2, width: 4, height: 8, rx: 2, fill: "#EA4335" }),
        h("rect", { x: 8, y: 10, width: 4, height: 8, rx: 2, fill: "#34A853" }),
      ]}
    </Svg>
  );
}

function fileIconColors(kind: FileKind, dark: boolean): {
  color: string;
  glyph: string;
} {
  if (kind === "folder") return { color: dark ? "#9AA0A6" : "#5F6368", glyph: "▲" };
  if (kind === "sheet") return { color: "#0F9D58", glyph: "S" };
  if (kind === "slide") return { color: "#F4B400", glyph: "P" };
  if (kind === "markdown") return { color: "#7B1FA2", glyph: "M" };
  if (kind === "pdf") return { color: "#D93025", glyph: "P" };
  if (kind === "image") return { color: "#00ACC1", glyph: "I" };
  if (kind === "office") return { color: "#00796B", glyph: "W" };
  if (kind === "other") return { color: "#80868B", glyph: "?" };
  return { color: "#2684FC", glyph: "D" };
}

export function GoogleFileIcon({
  kind,
  size = 18,
  dark = false,
}: {
  kind: FileKind;
  size?: number;
  dark?: boolean;
}) {
  if (!isWeb) {
    const { color, glyph } = fileIconColors(kind, dark);
    return (
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size * 0.25,
          backgroundColor: color,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Text style={{ fontSize: size * 0.55, fontWeight: "700", color: "#FFFFFF" }}>{glyph}</Text>
      </View>
    );
  }

  if (kind === "folder") {
    const color = dark ? "#9AA0A6" : "#5F6368";
    return (
      <Svg width={size} height={size}>
        {[
          h("path", {
            fill: color,
            d: "M3 6.5C3 5.12 4.12 4 5.5 4h4.38c.66 0 1.3.26 1.77.73L13.17 6H18.5C19.88 6 21 7.12 21 8.5v9C21 18.88 19.88 20 18.5 20h-13C4.12 20 3 18.88 3 17.5v-11z",
          }),
        ]}
      </Svg>
    );
  }

  if (kind === "sheet") {
    return (
      <Svg width={size} height={size}>
        {[
          h("rect", { x: 3, y: 3, width: 18, height: 18, rx: 3, fill: "#0F9D58" }),
          h("path", {
            d: "M3 9h18M3 15h18M9 3v18M15 3v18",
            stroke: "#FFFFFF",
            strokeWidth: 1.3,
            opacity: 0.92,
          }),
        ]}
      </Svg>
    );
  }

  if (kind === "slide") {
    return (
      <Svg width={size} height={size}>
        {[
          h("rect", { x: 3, y: 4, width: 18, height: 13, rx: 2, fill: "#F4B400" }),
          h("rect", { x: 5.2, y: 6.2, width: 13.6, height: 8.6, rx: 1, fill: "#FFFFFF", opacity: 0.92 }),
          h("path", {
            d: "M9 20h6M12 17v3",
            stroke: "#F4B400",
            strokeWidth: 2,
            strokeLinecap: "round",
          }),
        ]}
      </Svg>
    );
  }

  if (kind === "markdown") {
    return (
      <Svg width={size} height={size}>
        {[
          h("rect", { x: 2.5, y: 4, width: 19, height: 16, rx: 4, fill: "#7B1FA2" }),
          h(
            "text",
            {
              x: 12,
              y: 15.2,
              textAnchor: "middle",
              fontSize: 8.2,
              fontWeight: 700,
              fill: "#FFFFFF",
              fontFamily: "Arial, Helvetica, sans-serif",
            },
            "MD",
          ),
        ]}
      </Svg>
    );
  }

  if (kind === "pdf") {
    return (
      <Svg width={size} height={size}>
        {[
          h("path", {
            fill: "#D93025",
            d: "M6 2h7l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z",
          }),
          h("path", { fill: "#F28B82", d: "M13 2v5h5z" }),
          h(
            "text",
            {
              x: 12,
              y: 17,
              textAnchor: "middle",
              fontSize: 5.2,
              fontWeight: 700,
              fill: "#FFFFFF",
              fontFamily: "Arial, Helvetica, sans-serif",
            },
            "PDF",
          ),
        ]}
      </Svg>
    );
  }

  if (kind === "image") {
    return (
      <Svg width={size} height={size}>
        {[
          h("rect", { x: 3, y: 4, width: 18, height: 16, rx: 3, fill: "#00ACC1" }),
          h("circle", { cx: 8.2, cy: 9.2, r: 1.8, fill: "#FFFFFF", opacity: 0.95 }),
          h("path", {
            fill: "#FFFFFF",
            opacity: 0.92,
            d: "M5.2 17.5l3.8-4.6 2.6 2.9 2.2-2.2 4.8 3.9H5.2z",
          }),
        ]}
      </Svg>
    );
  }

  if (kind === "office") {
    return (
      <Svg width={size} height={size}>
        {[
          h("rect", { x: 3, y: 3, width: 18, height: 18, rx: 3, fill: "#00796B" }),
          h("path", {
            d: "M6.5 8.5h11M6.5 12h11M6.5 15.5h7",
            stroke: "#FFFFFF",
            strokeWidth: 1.5,
            strokeLinecap: "round",
            opacity: 0.92,
          }),
        ]}
      </Svg>
    );
  }

  if (kind === "other") {
    return (
      <Svg width={size} height={size}>
        {[
          h("path", {
            fill: "#80868B",
            d: "M6 2h7l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z",
          }),
          h("path", { fill: "#C4C7C5", d: "M13 2v5h5z" }),
          h("rect", { x: 7, y: 12, width: 8, height: 1.6, rx: 0.8, fill: "#FFFFFF", opacity: 0.9 }),
          h("rect", { x: 7, y: 15.5, width: 5.5, height: 1.6, rx: 0.8, fill: "#FFFFFF", opacity: 0.9 }),
        ]}
      </Svg>
    );
  }

  return (
    <Svg width={size} height={size}>
      {[
        h("path", {
          fill: "#2684FC",
          d: "M6 2h7l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z",
        }),
        h("path", { fill: "#9CC3FF", d: "M13 2v5h5z" }),
        h("rect", { x: 7, y: 11, width: 8, height: 1.6, rx: 0.8, fill: "#FFFFFF", opacity: 0.95 }),
        h("rect", { x: 7, y: 14.5, width: 8, height: 1.6, rx: 0.8, fill: "#FFFFFF", opacity: 0.95 }),
        h("rect", { x: 7, y: 18, width: 5.5, height: 1.6, rx: 0.8, fill: "#FFFFFF", opacity: 0.95 }),
      ]}
    </Svg>
  );
}

const NAV_GLYPHS: Record<GoogleNavIconName, string> = {
  "my-drive": "▲",
  shared: "⇄",
  recent: "◷",
  starred: "★",
  trash: "⌫",
  search: "⌕",
  refresh: "↻",
  list: "☰",
  grid: "⊞",
  people: "♟",
  more: "⋮",
  cloud: "☁",
  menu: "☰",
  external: "↗",
};

function navPaths(name: GoogleNavIconName, color: string): unknown[] {
  const stroke = {
    fill: "none",
    stroke: color,
    strokeWidth: 1.8,
    strokeLinecap: "round",
    strokeLinejoin: "round",
  };
  switch (name) {
    case "my-drive":
      return [
        h("path", {
          ...stroke,
          d: "M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z",
        }),
      ];
    case "shared":
      return [
        h("circle", { ...stroke, cx: 9, cy: 8, r: 3 }),
        h("path", { ...stroke, d: "M3.5 19c.6-3 2.7-4.5 5.5-4.5S13.9 16 14.5 19" }),
        h("path", { ...stroke, d: "M15 5.5a3 3 0 0 1 0 5.5M16.5 14.5c2 .5 3.4 1.9 4 4.5" }),
      ];
    case "recent":
      return [
        h("circle", { ...stroke, cx: 12, cy: 12, r: 8.5 }),
        h("path", { ...stroke, d: "M12 7.5V12l3 2" }),
      ];
    case "starred":
      return [
        h("path", {
          ...stroke,
          d: "m12 3.6 2.6 5.3 5.9.86-4.27 4.16 1.01 5.88L12 17l-5.24 2.76 1.01-5.88L3.5 9.76l5.9-.86L12 3.6z",
        }),
      ];
    case "trash":
      return [
        h("path", { ...stroke, d: "M4 7h16M9 7V4.5h6V7M6.5 7l.9 12.5h9.2L17.5 7M10 11v5M14 11v5" }),
      ];
    case "search":
      return [
        h("circle", { ...stroke, cx: 11, cy: 11, r: 7 }),
        h("path", { ...stroke, d: "m16.5 16.5 4.5 4.5" }),
      ];
    case "refresh":
      return [
        h("path", { ...stroke, d: "M20 12a8 8 0 1 1-2.34-5.66" }),
        h("path", { ...stroke, d: "M20 4v4.5h-4.5" }),
      ];
    case "list":
      return [
        h("path", { ...stroke, d: "M8 6h12M8 12h12M8 18h12" }),
        h("circle", { ...stroke, cx: 4, cy: 6, r: 0.8 }),
        h("circle", { ...stroke, cx: 4, cy: 12, r: 0.8 }),
        h("circle", { ...stroke, cx: 4, cy: 18, r: 0.8 }),
      ];
    case "grid":
      return [
        h("rect", { ...stroke, x: 4, y: 4, width: 6.5, height: 6.5, rx: 1 }),
        h("rect", { ...stroke, x: 13.5, y: 4, width: 6.5, height: 6.5, rx: 1 }),
        h("rect", { ...stroke, x: 4, y: 13.5, width: 6.5, height: 6.5, rx: 1 }),
        h("rect", { ...stroke, x: 13.5, y: 13.5, width: 6.5, height: 6.5, rx: 1 }),
      ];
    case "people":
      return [
        h("circle", { ...stroke, cx: 9, cy: 8, r: 3 }),
        h("path", { ...stroke, d: "M3 19c.7-3 2.9-4.5 6-4.5s5.3 1.5 6 4.5" }),
        h("circle", { ...stroke, cx: 17, cy: 9, r: 2.2 }),
        h("path", { ...stroke, d: "M16.2 14.7c2.5.3 4 1.7 4.6 4.3" }),
      ];
    case "more":
      return [
        h("circle", { cx: 12, cy: 5, r: 1.7, fill: color }),
        h("circle", { cx: 12, cy: 12, r: 1.7, fill: color }),
        h("circle", { cx: 12, cy: 19, r: 1.7, fill: color }),
      ];
    case "cloud":
      return [
        h("path", {
          ...stroke,
          d: "M7 18.5h10.2a4.3 4.3 0 0 0 .6-8.56A6 6 0 0 0 6.3 8.8 4.8 4.8 0 0 0 7 18.5z",
        }),
      ];
    case "menu":
      return [h("path", { ...stroke, d: "M4 7h16M4 12h16M4 17h16" })];
    case "external":
      return [
        h("path", { ...stroke, d: "M14 4h6v6M20 4l-9 9" }),
        h("path", { ...stroke, d: "M10 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-4" }),
      ];
    default:
      return [];
  }
}

export function GoogleNavIcon({
  name,
  size = 20,
  color = "#5F6368",
}: {
  name: GoogleNavIconName;
  size?: number;
  color?: string;
}) {
  if (!isWeb) {
    return (
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size * 0.28,
          backgroundColor: "#E8F0FE",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Text style={{ fontSize: size * 0.55, color, fontWeight: "600" }}>
          {NAV_GLYPHS[name]}
        </Text>
      </View>
    );
  }
  return (
    <Svg width={size} height={size}>
      {navPaths(name, color)}
    </Svg>
  );
}
