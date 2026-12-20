import { describe, expect, it } from "vitest";
import { I18N, SUPPORTED_LANGUAGES, getNextLang, normalizeLang, type Lang } from "../src/lib/i18n";

describe("msync-cloud i18n", () => {
  it("supports all 7 languages with complete non-empty keys", () => {
    const expected: Lang[] = ["id", "en", "zh-CN", "zh-TW", "ja", "ko", "ar"];
    expect(SUPPORTED_LANGUAGES.map((l) => l.code)).toEqual(expected);

    const baseKeys = Object.keys(I18N.en) as Array<keyof typeof I18N.en>;
    for (const code of expected) {
      const dict = I18N[code];
      expect(dict).toBeDefined();
      for (const key of baseKeys) {
        expect(typeof dict[key]).toBe("string");
        expect(dict[key].trim().length).toBeGreaterThan(0);
      }
    }
  });

  it("normalizes browser and regional locale codes cleanly", () => {
    expect(normalizeLang("zh_CN")).toBe("zh-CN");
    expect(normalizeLang("zh-Hans")).toBe("zh-CN");
    expect(normalizeLang("zh-TW")).toBe("zh-TW");
    expect(normalizeLang("zh-HK")).toBe("zh-TW");
    expect(normalizeLang("zh-Hant")).toBe("zh-TW");
    expect(normalizeLang("ja-JP")).toBe("ja");
    expect(normalizeLang("ko-KR")).toBe("ko");
    expect(normalizeLang("ar-SA")).toBe("ar");
    expect(normalizeLang("id-ID")).toBe("id");
    expect(normalizeLang("en-US")).toBe("en");
    expect(normalizeLang("unknown", "en")).toBe("en");
  });

  it("cycles cleanly through all supported languages", () => {
    expect(getNextLang("id")).toBe("en");
    expect(getNextLang("en")).toBe("zh-CN");
    expect(getNextLang("ar")).toBe("id");
  });
});
