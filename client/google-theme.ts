/**
 * Google Workspace Material 3 color tokens (Docs Blue, Sheets Green, Slides Amber, Markdown Purple).
 * Automatically adapts to Paseo's light/dark theme luminance.
 */
import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import type { FileKind } from "../shared/rpc";

function isDarkHex(color: string): boolean {
  const clean = color.trim().replace(/^#/, "");
  if (clean.length === 3) {
    const r = parseInt(clean[0]! + clean[0]!, 16);
    const g = parseInt(clean[1]! + clean[1]!, 16);
    const b = parseInt(clean[2]! + clean[2]!, 16);
    return (r * 299 + g * 587 + b * 114) / 1000 < 128;
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return (r * 299 + g * 587 + b * 114) / 1000 < 128;
    }
  }
  return false;
}

export interface GooglePalette {
  isDark: boolean;
  docsBlue: string;
  docsBlueDark: string;
  docsBlueSoft: string;
  docsBlueContainer: string;
  docsBlueOnContainer: string;
  sheetsGreen: string;
  sheetsGreenSoft: string;
  slidesAmber: string;
  slidesAmberSoft: string;
  markdownPurple: string;
  markdownPurpleSoft: string;
  googleRed: string;
  canvasBg: string;
  sidebarBg: string;
  headerBg: string;
  toolbarPillBg: string;
  paperBg: string;
  inputBg: string;
  codeBg: string;
  hoverBg: string;
  border: string;
  borderStrong: string;
  textPrimary: string;
  textSecondary: string;
  textOnPrimary: string;
}

export function getGooglePalette(theme: PluginSurfaceProps["theme"]): GooglePalette {
  const dark = isDarkHex(theme.colors.surface0);

  if (dark) {
    return {
      isDark: true,
      docsBlue: "#8AB4F8",
      docsBlueDark: "#669DF6",
      docsBlueSoft: "#1E3A5F",
      docsBlueContainer: "#004A77",
      docsBlueOnContainer: "#C2E7FF",
      sheetsGreen: "#81C995",
      sheetsGreenSoft: "#173B26",
      slidesAmber: "#FDD663",
      slidesAmberSoft: "#3E3010",
      markdownPurple: "#D7AEFB",
      markdownPurpleSoft: "#33224A",
      googleRed: "#F28B82",
      canvasBg: "#131314",
      sidebarBg: "#1B1C1E",
      headerBg: "#1E1F20",
      toolbarPillBg: "#282A2C",
      paperBg: "#1E1F20",
      inputBg: "#282A2C",
      codeBg: "#282A2C",
      hoverBg: "#2D2F31",
      border: "#3C4043",
      borderStrong: "#5F6368",
      textPrimary: "#E3E3E3",
      textSecondary: "#9AA0A6",
      textOnPrimary: "#062E6F",
    };
  }

  return {
    isDark: false,
    docsBlue: "#1A73E8",
    docsBlueDark: "#0B57D0",
    docsBlueSoft: "#E8F0FE",
    docsBlueContainer: "#C2E7FF",
    docsBlueOnContainer: "#001D35",
    sheetsGreen: "#0F9D58",
    sheetsGreenSoft: "#E6F4EA",
    slidesAmber: "#F4B400",
    slidesAmberSoft: "#FEF7E0",
    markdownPurple: "#7B1FA2",
    markdownPurpleSoft: "#F3E8FD",
    googleRed: "#D93025",
    canvasBg: "#F9FBFD",
    sidebarBg: "#F8FAFD",
    headerBg: "#FFFFFF",
    toolbarPillBg: "#EDF2FA",
    paperBg: "#FFFFFF",
    inputBg: "#FFFFFF",
    codeBg: "#F1F3F4",
    hoverBg: "#F1F3F4",
    border: "#E0E3E7",
    borderStrong: "#C4C7C5",
    textPrimary: "#1F1F1F",
    textSecondary: "#5F6368",
    textOnPrimary: "#FFFFFF",
  };
}

export function getFileKindMeta(kind: FileKind, g: GooglePalette): {
  label: string;
  shortLabel: string;
  badgeColor: string;
  softBg: string;
  badgeText: string;
} {
  if (kind === "sheet") {
    return {
      label: "Google Sheets",
      shortLabel: "表格",
      badgeColor: "#0F9D58",
      softBg: g.sheetsGreenSoft,
      badgeText: "S",
    };
  }
  if (kind === "slide") {
    return {
      label: "Google Slides",
      shortLabel: "幻灯片",
      badgeColor: "#F4B400",
      softBg: g.slidesAmberSoft,
      badgeText: "P",
    };
  }
  if (kind === "markdown") {
    return {
      label: "Markdown (.md)",
      shortLabel: "MD",
      badgeColor: "#7B1FA2",
      softBg: g.markdownPurpleSoft,
      badgeText: "M",
    };
  }
  return {
    label: "Google Docs",
    shortLabel: "文档",
    badgeColor: "#2684FC",
    softBg: g.docsBlueSoft,
    badgeText: "D",
  };
}
