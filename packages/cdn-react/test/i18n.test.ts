/**
 * Every key this pair can put on a screen resolves to a sentence, in all three
 * locales. Not "most of them" — the whole registry plus the whole UI vocabulary,
 * because a raw `error.400.invalid_format` on an upload control is exactly the
 * failure the generated bundles exist to prevent.
 */
import { describe, expect, it } from "vitest";
import {
  CDN_ERROR_CODES,
  CDN_ERRORS,
  CDN_I18N_KEYS,
  cdnI18nBundleEn,
  explainCdnError,
} from "../src/index.js";
import { cdnI18nBundleRu } from "../src/i18n/ru.js";
import { cdnI18nBundleEs } from "../src/i18n/es.js";

const LOCALES = {
  en: cdnI18nBundleEn,
  ru: cdnI18nBundleRu,
  es: cdnI18nBundleEs,
} as const;

describe("backend error codes", () => {
  for (const [locale, bundle] of Object.entries(LOCALES)) {
    it(`${locale}: every registry code resolves to a sentence`, () => {
      const missing = CDN_ERROR_CODES.filter(
        (code) => typeof bundle[code] !== "string" || bundle[code].length === 0
      );
      expect(missing).toEqual([]);
    });
  }

  it("the 14 keys stapel-cdn owns are carried by the pair itself", () => {
    // Upstream ships no `translations/` at all, so the generated ru/es bundles
    // cannot cover these. When it does, these lines are deleted and the keys
    // do not move — which is only safe if a test proves the coverage now.
    const owned = [
      CDN_I18N_KEYS.errorFileHashRequired,
      CDN_I18N_KEYS.errorFileTypeNotAllowed,
      CDN_I18N_KEYS.errorInvalidFormat,
      CDN_I18N_KEYS.errorInvalidHash,
      CDN_I18N_KEYS.errorInvalidImageType,
      CDN_I18N_KEYS.errorMissingFields,
      CDN_I18N_KEYS.errorNoFile,
      CDN_I18N_KEYS.errorStorageQuotaExceeded,
      CDN_I18N_KEYS.errorNoImages,
      CDN_I18N_KEYS.errorFileTooLarge,
      CDN_I18N_KEYS.errorImageDecoderUnavailable,
      CDN_I18N_KEYS.errorImageNotSanitizable,
      CDN_I18N_KEYS.errorImageTooManyPixels,
      CDN_I18N_KEYS.errorImageSanitizerBusy,
    ];
    expect(owned).toHaveLength(14);
    for (const code of owned) {
      for (const bundle of Object.values(LOCALES)) {
        expect(typeof bundle[code]).toBe("string");
      }
    }
  });

  it("remediation comes from the backend's declaration, not a guess", () => {
    expect(explainCdnError("error.413.file_too_large")).toBe("retry");
    expect(explainCdnError("error.400.invalid_format")).toBe("fix_input");
    expect(explainCdnError("error.503.image_decoder_unavailable")).toBe(
      "contact_support"
    );
    // The sanitiser keys (stapel-cdn 0.34/0.35): a busy sanitiser is
    // retryable (the server also sends Retry-After); a refused image is
    // terminal for that file, so a skin must not offer "retry" on it.
    expect(explainCdnError("error.503.image_sanitizer_busy")).toBe("retry");
    expect(explainCdnError("error.400.image_not_sanitizable")).toBe("fix_input");
    expect(explainCdnError("error.400.image_too_many_pixels")).toBe("fix_input");
    expect(CDN_ERRORS["error.400.image_too_many_pixels"].params).toEqual([
      "width",
      "height",
      "max",
    ]);
    expect(CDN_ERRORS["error.503.image_sanitizer_busy"].status).toBe(503);
    // stapel-cdn 0.37: a video that was not processed can be sent again; a
    // server without the tool cannot take any.
    expect(explainCdnError("error.503.video_not_processed")).toBe("retry");
    expect(explainCdnError("error.503.video_tool_unavailable")).toBe(
      "contact_support"
    );
    // A code this module does not own has no remediation to offer.
    expect(explainCdnError("cdn.upload.blocked.full")).toBeUndefined();
  });
});

describe("the pair's own UI keys", () => {
  const declared = Object.values(CDN_I18N_KEYS).filter(
    (key) => !key.startsWith("error.")
  );
  /**
   * A key catalogued as a PLURAL FAMILY has no flat entry: `tPlural` resolves
   * `<key>.<CLDR category>`, then `<key>.other`. Which categories a language
   * defines is a fact about the language (ru has a paucal, es does not), so the
   * floor a test may demand is `other` — everywhere — plus `one` in the two
   * locales that have it.
   */
  const families = declared.filter(
    (key) => `${key}.other` in cdnI18nBundleEn
  );
  const flatKeys = declared.filter((key) => !families.includes(key));

  it("at least one key is catalogued as a plural family", () => {
    // The counted noun this pair renders most is "photos"; before it was a
    // family the gallery said "1 of 1 photos" in all three locales.
    expect(families).toContain(CDN_I18N_KEYS.galleryCount);
  });

  for (const [locale, bundle] of Object.entries(LOCALES)) {
    it(`${locale}: every UI key has copy`, () => {
      const missing = flatKeys.filter(
        (key) => typeof bundle[key] !== "string" || bundle[key].length === 0
      );
      expect(missing).toEqual([]);
    });

    it(`${locale}: every plural family ships its CLDR categories`, () => {
      for (const family of families) {
        expect(bundle[`${family}.other`], family).toBeTruthy();
        // `en`, `ru` and `es` all define `one`; a locale that did not would be
        // exempt here rather than forced to invent a form it has no use for.
        expect(bundle[`${family}.one`], family).toBeTruthy();
      }
    });
  }

  it("the interpolation slots match across locales", () => {
    const slots = (text: string): string[] =>
      [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1] ?? "").sort();
    const compared = [
      ...flatKeys,
      ...families.flatMap((family) => [`${family}.one`, `${family}.other`]),
    ];
    for (const key of compared) {
      const en = slots(String(cdnI18nBundleEn[key]));
      expect(slots(String(cdnI18nBundleRu[key])), key).toEqual(en);
      expect(slots(String(cdnI18nBundleEs[key])), key).toEqual(en);
    }
  });

  it("every phase has a sentence — a phase with no copy is a blank status line", () => {
    const phases = [
      "idle",
      "hashing",
      "checking",
      "uploading",
      "processing",
      "done",
      "canceled",
      "failed",
    ];
    expect(phases).toHaveLength(8);
    const phaseKeys = Object.values(CDN_I18N_KEYS).filter((key) =>
      key.startsWith("cdn.phase.")
    );
    expect(phaseKeys).toHaveLength(8);
  });
});
