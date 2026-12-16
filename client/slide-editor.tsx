import { useSettings, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { useMemo, useRef, useState, useEffect } from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import type { SlidePage } from "../shared/rpc";
import { pluginSettings } from "../shared/settings";
import { GoogleFileIcon } from "./google-icons";
import { getGooglePalette, type GooglePalette } from "./google-theme";
import { getStrings, resolveLocale } from "./i18n";
import { openExternal } from "./web";

const DEFAULT_SLIDES_API_URL =
  "https://console.developers.google.com/apis/api/slides.googleapis.com/overview";

const slideShadow =
  Platform.OS === "web"
    ? { boxShadow: "0 2px 8px rgba(0,0,0,0.08)" }
    : { elevation: 3 };

function slideCanvasBg(g: GooglePalette): string {
  return g.isDark ? "#131314" : "#F9FBFD";
}

export function SlideEditor({
  theme,
  layout,
  slides,
  slidesApiEnabled = true,
  slidesApiHint,
  onSaveSlide,
  onAddSlide,
  onDirtyChange,
}: {
  theme: PluginSurfaceProps["theme"];
  layout?: PluginSurfaceProps["layout"];
  slides: SlidePage[];
  slidesApiEnabled?: boolean;
  slidesApiHint?: string | null;
  onSaveSlide(input: { slideId: string; title: string; body: string }): Promise<unknown>;
  onAddSlide(input: { title?: string; body?: string }): Promise<unknown>;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const g = useMemo(() => getGooglePalette(theme), [theme]);
  const settingsState = useSettings(pluginSettings);
  const locale = resolveLocale(
    settingsState.status === "ready" ? settingsState.values.uiLanguage : "auto",
  );
  const t = useMemo(() => getStrings(locale), [locale]);
  const { width } = useWindowDimensions();
  const compact = width < 680 || Boolean(layout?.compact);

  const [localSlides, setLocalSlides] = useState<SlidePage[]>(slides);
  const [activeIndex, setActiveIndex] = useState(0);
  const [dirtyMap, setDirtyMap] = useState<Record<string, boolean>>({});
  const dirtyRef = useRef<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const [presenting, setPresenting] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const pendingSelectLastRef = useRef(false);
  const prevSlideCountRef = useRef(slides.length);
  const onDirtyChangeRef = useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;
  const anyDirty = Object.values(dirtyMap).some(Boolean);

  useEffect(() => {
    onDirtyChangeRef.current?.(anyDirty);
  }, [anyDirty]);

  useEffect(() => {
    setLocalSlides((prev) =>
      slides.map((slide) => {
        const existing = prev.find((item) => item.slideId === slide.slideId);
        if (existing && dirtyRef.current[slide.slideId]) {
          return { ...slide, title: existing.title, body: existing.body };
        }
        return slide;
      }),
    );
    if (
      pendingSelectLastRef.current &&
      slides.length > prevSlideCountRef.current
    ) {
      pendingSelectLastRef.current = false;
      setActiveIndex(slides.length - 1);
    } else if (slides.length > 0 && activeIndex >= slides.length) {
      setActiveIndex(slides.length - 1);
    }
    prevSlideCountRef.current = slides.length;
  }, [slides]);

  const activeSlide = localSlides[activeIndex] ?? localSlides[0] ?? null;
  const currentIndex = activeSlide
    ? Math.max(
        0,
        localSlides.findIndex((slide) => slide.slideId === activeSlide.slideId),
      )
    : 0;
  const dirty = activeSlide ? Boolean(dirtyMap[activeSlide.slideId]) : false;
  const readOnly = !slidesApiEnabled;

  function markDirty(slideId: string, value: boolean) {
    setDirtyMap((prev) => {
      const next = { ...prev, [slideId]: value };
      dirtyRef.current = next;
      return next;
    });
  }

  function updateActiveField(field: "title" | "body", value: string) {
    if (!activeSlide || readOnly) return;
    setLocalSlides((prev) =>
      prev.map((slide) =>
        slide.slideId === activeSlide.slideId ? { ...slide, [field]: value } : slide,
      ),
    );
    markDirty(activeSlide.slideId, true);
  }

  async function handleSaveCurrent() {
    if (!activeSlide || saving || readOnly) return;
    setSaving(true);
    try {
      await onSaveSlide({
        slideId: activeSlide.slideId,
        title: activeSlide.title,
        body: activeSlide.body,
      });
      markDirty(activeSlide.slideId, false);
    } catch {
      // Parent mutation surfaces the error toast.
    } finally {
      setSaving(false);
    }
  }

  async function handleAddSlide() {
    if (adding || readOnly) return;
    setAdding(true);
    pendingSelectLastRef.current = true;
    try {
      await onAddSlide({});
    } catch {
      pendingSelectLastRef.current = false;
    } finally {
      setAdding(false);
    }
  }

  const pageLabel = t.slidePageIndicator
    .replace("{current}", String(localSlides.length > 0 ? currentIndex + 1 : 0))
    .replace("{total}", String(localSlides.length));

  const enableUrl =
    slidesApiHint && /^https?:\/\//i.test(slidesApiHint)
      ? slidesApiHint
      : DEFAULT_SLIDES_API_URL;

  const toolbarButtonStyle = {
    height: 28,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "transparent",
    alignItems: "center" as const,
    justifyContent: "center" as const,
  };

  const renderThumbnail = (slide: SlidePage, index: number, thumbWidth: number) => {
    const selected = slide.slideId === activeSlide?.slideId;
    const pageNum = slide.pageNumber || index + 1;
    return (
      <Pressable
        key={slide.slideId || `slide-${index}`}
        accessibilityRole="button"
        accessibilityLabel={`${t.slidePageIndicator
          .replace("{current}", String(pageNum))
          .replace("{total}", String(localSlides.length))}`}
        onPress={() => setActiveIndex(index)}
        style={{
          width: thumbWidth,
          padding: 4,
          borderRadius: 10,
          backgroundColor: selected
            ? g.isDark
              ? g.slidesAmberSoft
              : "#FEF7E0"
            : "transparent",
        }}
      >
        <View
          style={{
            width: "100%",
            aspectRatio: 16 / 9,
            backgroundColor: "#FFFFFF",
            borderRadius: 6,
            borderWidth: selected ? 2 : 1,
            borderColor: selected ? "#F4B400" : g.border,
            padding: 6,
            gap: 3,
            overflow: "hidden",
          }}
        >
          <Text style={{ fontSize: 8, fontWeight: "600", color: "#80868B" }}>{pageNum}</Text>
          <Text
            numberOfLines={2}
            style={{ fontSize: 8, fontWeight: "700", color: "#1F1F1F", lineHeight: 10 }}
          >
            {slide.title || t.slideTitlePlaceholder}
          </Text>
          <Text
            numberOfLines={3}
            style={{ fontSize: 6, color: "#5F6368", lineHeight: 8 }}
          >
            {slide.body}
          </Text>
        </View>
      </Pressable>
    );
  };

  if (presenting) {
    return (
      <View
        style={{
          flex: 1,
          minHeight: 0,
          backgroundColor: slideCanvasBg(g),
          alignItems: "center",
          justifyContent: "center",
          padding: 20,
          position: "relative",
        }}
      >
        <View
          style={{
            width: "100%",
            maxWidth: 900,
            aspectRatio: 16 / 9,
            backgroundColor: "#FFFFFF",
            borderWidth: 1,
            borderColor: "#DADCE0",
            borderRadius: 4,
            padding: 36,
            alignItems: "center",
            justifyContent: "center",
            gap: 16,
            ...slideShadow,
          }}
        >
          {activeSlide ? (
            <>
              <Text
                style={{
                  fontSize: 32,
                  fontWeight: "700",
                  color: "#1F1F1F",
                  textAlign: "center",
                }}
              >
                {activeSlide.title}
              </Text>
              <Text
                style={{
                  fontSize: 18,
                  lineHeight: 30,
                  color: "#3C4043",
                  textAlign: "center",
                }}
              >
                {activeSlide.body}
              </Text>
            </>
          ) : (
            <Text style={{ fontSize: 18, color: "#5F6368" }}>{t.slideEmpty}</Text>
          )}
        </View>

        <View
          style={{
            position: "absolute",
            bottom: 18,
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            backgroundColor: g.paperBg,
            borderWidth: 1,
            borderColor: g.border,
            borderRadius: 24,
            paddingHorizontal: 8,
            paddingVertical: 6,
            ...slideShadow,
          }}
        >
          <Pressable
            accessibilityRole="button"
            disabled={currentIndex <= 0}
            onPress={() => setActiveIndex(Math.max(0, currentIndex - 1))}
            style={{
              ...toolbarButtonStyle,
              opacity: currentIndex <= 0 ? 0.35 : 1,
            }}
          >
            <Text style={{ fontSize: 12, color: g.textPrimary }}>{t.slidePrev}</Text>
          </Pressable>
          <Text style={{ fontSize: 12, fontWeight: "600", color: g.textPrimary, paddingHorizontal: 8 }}>
            {currentIndex + 1} / {localSlides.length}
          </Text>
          <Pressable
            accessibilityRole="button"
            disabled={currentIndex >= localSlides.length - 1}
            onPress={() =>
              setActiveIndex(Math.min(localSlides.length - 1, currentIndex + 1))
            }
            style={{
              ...toolbarButtonStyle,
              opacity: currentIndex >= localSlides.length - 1 ? 0.35 : 1,
            }}
          >
            <Text style={{ fontSize: 12, color: g.textPrimary }}>{t.slideNext}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => setPresenting(false)}
            style={toolbarButtonStyle}
          >
            <Text style={{ fontSize: 12, fontWeight: "600", color: g.docsBlueDark }}>
              {t.slideExitPresent}
            </Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, minHeight: 0, backgroundColor: slideCanvasBg(g) }}>
      {!slidesApiEnabled ? (
        <View
          style={{
            marginHorizontal: 12,
            marginTop: 10,
            paddingHorizontal: 12,
            paddingVertical: 9,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: "#F4B400",
            backgroundColor: g.isDark ? "#3E3010" : "#FEF7E0",
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 8,
          }}
        >
          <Text style={{ flex: 1, minWidth: 160, fontSize: 12, lineHeight: 18, color: g.textPrimary }}>
            {t.slideApiDisabledNotice}
          </Text>
          <Pressable
            accessibilityRole="link"
            onPress={() => void openExternal(enableUrl)}
            style={{
              height: 28,
              paddingHorizontal: 10,
              borderRadius: 14,
              borderWidth: 1,
              borderColor: "#F4B400",
              backgroundColor: g.paperBg,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: "600", color: g.textPrimary }}>
              {t.slideEnableApi}
            </Text>
          </Pressable>
        </View>
      ) : null}

      <View style={{ paddingHorizontal: 12, paddingTop: 10, paddingBottom: 8 }}>
        <View
          style={{
            height: 42,
            borderRadius: 21,
            backgroundColor: g.isDark ? "#282A2C" : "#EDF2FA",
            overflow: "hidden",
          }}
        >
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ flex: 1 }}
            contentContainerStyle={{
              alignItems: "center",
              gap: 4,
              paddingHorizontal: 10,
            }}
          >
            <GoogleFileIcon kind="slide" size={20} dark={g.isDark} />
            <Text style={{ fontSize: 12, fontWeight: "600", color: g.textPrimary, paddingHorizontal: 6 }}>
              {pageLabel}
            </Text>

            <Pressable
              accessibilityRole="button"
              disabled={readOnly || adding}
              onPress={() => void handleAddSlide()}
              style={{
                ...toolbarButtonStyle,
                backgroundColor: g.paperBg,
                borderColor: g.border,
                opacity: readOnly || adding ? 0.45 : 1,
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: "500", color: g.textPrimary }}>
                {t.slideNew}
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              disabled={currentIndex <= 0}
              onPress={() => setActiveIndex(Math.max(0, currentIndex - 1))}
              style={{ ...toolbarButtonStyle, opacity: currentIndex <= 0 ? 0.35 : 1 }}
            >
              <Text style={{ fontSize: 12, color: g.textPrimary }}>{t.slidePrev}</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              disabled={currentIndex >= localSlides.length - 1}
              onPress={() =>
                setActiveIndex(Math.min(localSlides.length - 1, currentIndex + 1))
              }
              style={{
                ...toolbarButtonStyle,
                opacity: currentIndex >= localSlides.length - 1 ? 0.35 : 1,
              }}
            >
              <Text style={{ fontSize: 12, color: g.textPrimary }}>{t.slideNext}</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              disabled={!activeSlide}
              onPress={() => setPresenting(true)}
              style={{
                ...toolbarButtonStyle,
                backgroundColor: g.paperBg,
                borderColor: g.border,
                opacity: activeSlide ? 1 : 0.4,
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: "500", color: g.textPrimary }}>
                {t.slidePresent}
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              disabled={!activeSlide || readOnly || saving}
              onPress={() => void handleSaveCurrent()}
              style={{
                ...toolbarButtonStyle,
                paddingHorizontal: 12,
                backgroundColor: dirty
                  ? g.isDark
                    ? g.slidesAmberSoft
                    : "#FEF7E0"
                  : g.paperBg,
                borderColor: dirty ? "#F4B400" : g.border,
                opacity: !activeSlide || readOnly || saving ? 0.45 : 1,
              }}
            >
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: "600",
                  color: g.textPrimary,
                }}
              >
                {saving ? t.commonSaving : t.slideSaveCurrent}
              </Text>
            </Pressable>
          </ScrollView>
        </View>
      </View>

      <View style={{ flex: 1, minHeight: 0, flexDirection: compact ? "column" : "row" }}>
        {compact ? (
          localSlides.length > 0 ? (
            <View style={{ maxHeight: 106 }}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 4, gap: 8 }}
              >
                {localSlides.map((slide, index) =>
                  renderThumbnail(slide, index, 148),
                )}
              </ScrollView>
            </View>
          ) : null
        ) : (
          <View style={{ width: 176 }}>
            <ScrollView
              style={{ flex: 1 }}
              contentContainerStyle={{ padding: 12, gap: 10 }}
            >
              {localSlides.map((slide, index) =>
                renderThumbnail(slide, index, 148),
              )}
            </ScrollView>
          </View>
        )}

        <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{
              padding: compact ? 12 : 18,
              alignItems: "center",
            }}
          >
            {activeSlide ? (
              <View
                style={{
                  width: "100%",
                  maxWidth: 820,
                  aspectRatio: 16 / 9,
                  backgroundColor: "#FFFFFF",
                  borderWidth: 1,
                  borderColor: "#DADCE0",
                  borderRadius: 4,
                  padding: compact ? 20 : 28,
                  gap: 8,
                  ...slideShadow,
                }}
              >
                <TextInput
                  value={activeSlide.title}
                  editable={!readOnly}
                  onChangeText={(value) => updateActiveField("title", value)}
                  placeholder={t.slideTitlePlaceholder}
                  placeholderTextColor="#9AA0A6"
                  style={{
                    fontSize: 26,
                    fontWeight: "700",
                    color: "#1F1F1F",
                    backgroundColor: "transparent",
                    padding: 0,
                    borderWidth: 0,
                    textAlignVertical: "top",
                  }}
                />
                <View style={{ height: 1, backgroundColor: "#F1F3F4" }} />
                <TextInput
                  value={activeSlide.body}
                  editable={!readOnly}
                  multiline
                  onChangeText={(value) => updateActiveField("body", value)}
                  placeholder={t.slideBodyPlaceholder}
                  placeholderTextColor="#9AA0A6"
                  style={{
                    flex: 1,
                    fontSize: 15,
                    lineHeight: 25.5,
                    color: "#1F1F1F",
                    backgroundColor: "transparent",
                    padding: 0,
                    borderWidth: 0,
                    textAlignVertical: "top",
                  }}
                />
              </View>
            ) : (
              <View
                style={{
                  width: "100%",
                  maxWidth: 820,
                  minHeight: 240,
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 12,
                }}
              >
                <Text style={{ fontSize: 15, fontWeight: "500", color: g.textPrimary }}>
                  {t.slideEmpty}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  disabled={readOnly || adding}
                  onPress={() => void handleAddSlide()}
                  style={{
                    height: 36,
                    paddingHorizontal: 16,
                    borderRadius: 18,
                    backgroundColor: "#F4B400",
                    alignItems: "center",
                    justifyContent: "center",
                    opacity: readOnly || adding ? 0.5 : 1,
                  }}
                >
                  <Text style={{ fontSize: 12.5, fontWeight: "600", color: "#1F1F1F" }}>
                    {t.slideNew}
                  </Text>
                </Pressable>
              </View>
            )}
          </ScrollView>

          <View
            style={{
              borderTopWidth: 1,
              borderTopColor: g.border,
              backgroundColor: g.paperBg,
            }}
          >
            <Pressable
              accessibilityRole="button"
              onPress={() => setNotesOpen((value) => !value)}
              style={{
                height: 36,
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                paddingHorizontal: 16,
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: "600", color: g.textPrimary }}>
                {t.slideSpeakerNotes}
              </Text>
              <Text style={{ fontSize: 12, color: g.textSecondary }}>
                {notesOpen ? "▾" : "▸"}
              </Text>
            </Pressable>
            {notesOpen ? (
              <ScrollView
                style={{ maxHeight: 120 }}
                contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 12 }}
              >
                <Text style={{ fontSize: 12.5, lineHeight: 18, color: g.textSecondary }}>
                  {activeSlide?.speakerNotes || t.slideSpeakerNotesEmpty}
                </Text>
              </ScrollView>
            ) : null}
          </View>
        </View>
      </View>
    </View>
  );
}
