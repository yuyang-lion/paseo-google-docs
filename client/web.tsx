import { createElement, type ReactElement } from "react";
import { Linking, Platform, Text, View } from "react-native";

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

export function GoogleNativeIframe({
  url,
  title,
  frameKey,
}: {
  url: string;
  title: string;
  frameKey: number;
}) {
  if (!isWebPlatform) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>
        <Text style={{ fontSize: 13.5, color: "#5F6368", textAlign: "center" }}>
          移动端请点击右上角「原网页打开」进入 Google 原生编辑页面，或切换到「快速预览 / 源码编辑」。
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
