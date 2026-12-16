import { useSettings } from "@getpaseo/plugin/client";
import { createElement, useMemo, type ReactElement } from "react";
import { Linking, Platform, Text, View } from "react-native";
import { pluginSettings } from "../shared/settings";
import { getStrings, resolveLocale } from "./i18n";

// This plugin typechecks without the DOM library. Declare only what this module uses.
declare const window: { open(url: string, target: string, features: string): unknown };

export const isWebPlatform = Platform.OS === "web";

const domEl = createElement as unknown as (
  tag: string,
  props: Record<string, unknown>,
  ...children: unknown[]
) => ReactElement;

export async function openExternal(url: string): Promise<void> {
  if (Platform.OS === "web") {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  await Linking.openURL(url);
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  const globals = globalThis as unknown as {
    navigator?: { clipboard?: { writeText?: (value: string) => Promise<void> } };
    document?: {
      createElement(tag: string): {
        value?: string;
        style?: Record<string, string>;
        setAttribute?(name: string, value: string): void;
        select?(): void;
      };
      body?: { appendChild(node: unknown): void; removeChild(node: unknown): void };
      execCommand?: (command: string) => boolean;
    };
  };
  try {
    const clipboard = globals.navigator?.clipboard;
    if (clipboard && typeof clipboard.writeText === "function") {
      await clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy DOM copy path.
  }
  if (Platform.OS !== "web") return false;
  try {
    const doc = globals.document;
    if (!doc || typeof doc.createElement !== "function" || typeof doc.execCommand !== "function") {
      return false;
    }
    const el = doc.createElement("textarea");
    el.value = text;
    el.setAttribute?.("readonly", "");
    if (el.style) {
      el.style.position = "fixed";
      el.style.left = "-9999px";
      el.style.opacity = "0";
    }
    doc.body?.appendChild(el);
    el.select?.();
    const ok = Boolean(doc.execCommand("copy"));
    doc.body?.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export function GoogleNativeIframe({
  url,
  title,
  frameKey,
}: {
  url: string;
  title: string;
  frameKey: number;
}) {
  const settingsState = useSettings(pluginSettings);
  const locale = resolveLocale(
    settingsState.status === "ready" ? settingsState.values.uiLanguage : "auto",
  );
  const t = useMemo(() => getStrings(locale), [locale]);

  if (!isWebPlatform) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>
        <Text style={{ fontSize: 13.5, color: "#5F6368", textAlign: "center" }}>
          {t.webNativeIframeMobileHint}
        </Text>
      </View>
    );
  }

  return domEl(
    "div",
    {
      style: {
        display: "flex",
        flexDirection: "column",
        flex: "1 1 0%",
        width: "100%",
        height: "100%",
        minHeight: "540px",
        position: "relative",
        backgroundColor: "#FFFFFF",
      },
    },
    domEl("iframe", {
      key: `${url}#${frameKey}`,
      src: url,
      title,
      allow: "clipboard-read; clipboard-write; fullscreen",
      referrerPolicy: "no-referrer-when-downgrade",
      style: {
        width: "100%",
        height: "100%",
        minHeight: "540px",
        flex: "1 1 0%",
        border: "none",
        display: "block",
        backgroundColor: "#FFFFFF",
      },
    }),
  );
}
