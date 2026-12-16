import { useState } from "react";
import { Platform, Pressable, ScrollView, Text, View } from "react-native";
import type { CreatableFileKind, DriveSection } from "../shared/rpc";
import { GoogleFileIcon, GoogleNavIcon, GooglePlusIcon, type GoogleNavIconName } from "./google-icons";
import type { GooglePalette } from "./google-theme";
import type { Strings } from "./i18n";

const softButtonShadow =
  Platform.OS === "web"
    ? { boxShadow: "0 1px 3px rgba(0,0,0,0.16), 0 1px 2px rgba(0,0,0,0.1)" }
    : { elevation: 3 };
const popupShadow =
  Platform.OS === "web"
    ? { boxShadow: "0 6px 20px rgba(0,0,0,0.16)" }
    : { elevation: 10 };

function driveBg(g: GooglePalette): string {
  return g.isDark ? "#1B1C1E" : "#F8FAFD";
}

function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return "—";
  if (bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(value >= 10 || idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function DriveSidebar({
  g,
  t,
  compact = false,
  open = true,
  onClose,
  section,
  onSelectSection,
  createDocPending,
  onCreateDoc,
  onOpenNewFolder,
  onUploadFile,
  storageUsage,
  storageLimit,
}: {
  g: GooglePalette;
  t: Strings;
  compact?: boolean;
  open?: boolean;
  onClose?(): void;
  section: DriveSection;
  onSelectSection(section: DriveSection): void;
  createDocPending: boolean;
  onCreateDoc(item: { id: CreatableFileKind; defaultTitle: string }): void;
  onOpenNewFolder(): void;
  onUploadFile?(): void;
  storageUsage: number | null;
  storageLimit: number | null;
}) {
  const [createMenuOpen, setCreateMenuOpen] = useState(false);

  const sectionItems: Array<{ id: DriveSection; label: string; icon: GoogleNavIconName }> = [
    { id: "my-drive", label: t.navMyDrive, icon: "my-drive" },
    { id: "shared", label: t.navShared, icon: "shared" },
    { id: "recent", label: t.navRecent, icon: "recent" },
    { id: "starred", label: t.navStarred, icon: "starred" },
    { id: "trash", label: t.navTrash, icon: "trash" },
  ];
  const createItems: Array<{ id: CreatableFileKind; label: string; defaultTitle: string }> = [
    { id: "doc", label: t.createDocLabel, defaultTitle: t.untitledDoc },
    { id: "sheet", label: t.createSheetLabel, defaultTitle: t.untitledSheet },
    { id: "slide", label: t.createSlideLabel, defaultTitle: t.untitledSlide },
    { id: "markdown", label: t.createMarkdownLabel, defaultTitle: t.untitledMarkdown },
  ];

  const quotaPercent =
    storageUsage !== null && storageLimit !== null && storageLimit > 0
      ? Math.min(100, (storageUsage / storageLimit) * 100)
      : 0;

  return (
    <>
      {compact && open ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t.browserCloseDrawer}
          onPress={onClose}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 55,
            backgroundColor: "rgba(0,0,0,0.28)",
          }}
        />
      ) : null}
      {!compact || open ? (
        <View
          style={{
            width: compact ? 240 : 204,
            zIndex: compact ? 60 : 40,
            position: compact ? "absolute" : "relative",
            ...(compact ? { top: 0, bottom: 0, left: 0 } : {}),
          }}
        >
          <View
            style={{
              flex: 1,
              paddingHorizontal: 14,
              paddingTop: 8,
              paddingBottom: 12,
              backgroundColor: driveBg(g),
            }}
          >
      <View style={{ position: "relative", zIndex: 70, alignSelf: "flex-start" }}>
        <Pressable
          accessibilityRole="button"
          onPress={() => setCreateMenuOpen((value) => !value)}
          style={{
            width: 110,
            height: 48,
            borderRadius: 14,
            backgroundColor: g.paperBg,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            ...softButtonShadow,
          }}
        >
          <GooglePlusIcon size={20} />
          <Text style={{ fontSize: 14, fontWeight: "500", color: g.textPrimary }}>
            {t.browserNew}
          </Text>
        </Pressable>

        {createMenuOpen ? (
          <View
            style={{
              position: "absolute",
              top: 54,
              left: 0,
              width: 212,
              zIndex: 60,
              backgroundColor: g.paperBg,
              borderRadius: 10,
              paddingVertical: 6,
              ...popupShadow,
            }}
          >
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setCreateMenuOpen(false);
                onOpenNewFolder();
              }}
              style={{
                height: 38,
                paddingHorizontal: 14,
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
              }}
            >
              <GoogleFileIcon kind="folder" size={18} dark={g.isDark} />
              <Text style={{ fontSize: 13, color: g.textPrimary }}>{t.browserNewFolder}</Text>
            </Pressable>
            {onUploadFile ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setCreateMenuOpen(false);
                  onUploadFile();
                }}
                style={{
                  height: 38,
                  paddingHorizontal: 14,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                }}
              >
                <Text style={{ width: 18, textAlign: "center", fontSize: 16, color: g.textSecondary }}>
                  ⇧
                </Text>
                <Text style={{ fontSize: 13, color: g.textPrimary }}>
                  {t.browserUploadFile}
                </Text>
              </Pressable>
            ) : null}
            <View
              style={{
                height: 1,
                backgroundColor: g.border,
                marginVertical: 4,
                marginHorizontal: 10,
              }}
            />
            {createItems.map((item) => (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                disabled={createDocPending}
                onPress={() => {
                  setCreateMenuOpen(false);
                  onCreateDoc(item);
                }}
                style={{
                  height: 38,
                  paddingHorizontal: 14,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                }}
              >
                <GoogleFileIcon kind={item.id} size={18} dark={g.isDark} />
                <Text style={{ fontSize: 13, color: g.textPrimary }}>{item.label}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>

      <View style={{ marginTop: 16, gap: 2 }}>
        {sectionItems.map((item) => {
          const active = section === item.id;
          const selectedBg = g.isDark ? g.docsBlueContainer : "#C2E7FF";
          const selectedText = g.isDark ? g.docsBlueOnContainer : "#001D35";
          return (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              onPress={() => {
                setCreateMenuOpen(false);
                onSelectSection(item.id);
              }}
              style={{
                height: 34,
                borderRadius: 17,
                paddingHorizontal: 14,
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                backgroundColor: active ? selectedBg : "transparent",
              }}
            >
              <GoogleNavIcon
                name={item.icon}
                size={18}
                color={active ? selectedText : g.textSecondary}
              />
              <Text
                style={{
                  fontSize: 13,
                  fontWeight: active ? "500" : "400",
                  color: active ? selectedText : g.textPrimary,
                }}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={{ flex: 1 }} />

      {storageUsage !== null ? (
        <View style={{ paddingHorizontal: 10, gap: 6 }}>
          <View
            style={{
              height: 4,
              borderRadius: 2,
              backgroundColor: g.isDark ? "#3C4043" : "#E1E5EA",
              overflow: "hidden",
            }}
          >
            <View
              style={{
                width: `${quotaPercent}%`,
                height: 4,
                borderRadius: 2,
                backgroundColor: g.docsBlue,
              }}
            />
          </View>
          <Text style={{ fontSize: 11, color: g.textSecondary }}>
            {storageLimit !== null
              ? `${t.browserStorageUsed} ${formatBytes(storageUsage)} / ${formatBytes(storageLimit)}`
              : `${t.browserStorageUsed} ${formatBytes(storageUsage)}`}
          </Text>
        </View>
      ) : null}
          </View>
        </View>
      ) : null}
    </>
  );
}
