import { describe, expect, it } from "vitest";
import { getStrings, resolveLocale } from "../client/i18n";

describe("i18n resolveLocale", () => {
  it("resolves auto from browser navigator language", () => {
    expect(resolveLocale("auto", "zh-CN")).toBe("zh-CN");
    expect(resolveLocale("auto", "zh-TW")).toBe("zh-CN");
    expect(resolveLocale("auto", "ZH-cn")).toBe("zh-CN");
    expect(resolveLocale("auto", "en-US")).toBe("en");
    expect(resolveLocale("auto", "fr-FR")).toBe("en");
    expect(resolveLocale("auto", "")).toBe("en");
  });

  it("honors explicit language settings case-insensitively", () => {
    expect(resolveLocale("zh-CN", "en-US")).toBe("zh-CN");
    expect(resolveLocale("zh", "en-US")).toBe("zh-CN");
    expect(resolveLocale("EN", "zh-CN")).toBe("en");
    expect(resolveLocale("en-US", "zh-CN")).toBe("en");
    expect(resolveLocale("AUTO", "zh-CN")).toBe("zh-CN");
  });
});

describe("i18n dictionaries", () => {
  it("has 100% identical key sets for en and zh-CN with no empty strings", () => {
    const en = getStrings("en");
    const zh = getStrings("zh-CN");
    const enKeys = Object.keys(en).sort();
    const zhKeys = Object.keys(zh).sort();
    expect(zhKeys).toEqual(enKeys);
    for (const key of enKeys) {
      const enValue = (en as Record<string, string>)[key];
      const zhValue = (zh as Record<string, string>)[key];
      expect(typeof enValue).toBe("string");
      expect(typeof zhValue).toBe("string");
      expect(enValue.trim().length).toBeGreaterThan(0);
      expect(zhValue.trim().length).toBeGreaterThan(0);
    }
  });

  it("returns the requested locale dictionary", () => {
    expect(getStrings("zh-CN").authLogin).toBe("登录");
    expect(getStrings("en").authLogin).toBe("Sign in");
  });
});
