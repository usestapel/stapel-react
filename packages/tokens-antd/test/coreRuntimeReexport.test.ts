/**
 * The document runtime has ONE implementation, `@stapel/core/dom`; this
 * package re-exports it under the names it always published. Same function
 * objects, not copies — two copies would mean two MutationObservers, two
 * scroll-lock counters, and two answers to "what mode is the page in".
 */
import { describe, expect, it } from "vitest";
import * as dom from "@stapel/core/dom";
import * as root from "../src/index.js";
import * as skin from "../src/skin.js";

describe("tokens-antd re-exports @stapel/core/dom", () => {
  it("root: the theme readers are core's", () => {
    for (const name of ["THEME_ATTRIBUTE", "BRAND_ATTRIBUTE", "resolveThemeMode", "hostBrandScope", "hostBrandFingerprint"] as const) {
      expect(root[name], name).toBe(dom[name]);
    }
  });

  it("/skin: the hooks and helpers are core's", () => {
    for (const name of [
      "useThemeMode",
      "subscribeThemeMode",
      "useHostBrand",
      "subscribeHostBrand",
      "useDialogSurface",
      "MODAL_MEDIA_QUERY",
      "lockPageScroll",
      "pageScrollLockCount",
      "useElementWidth",
      "visuallyHidden",
    ] as const) {
      expect(skin[name], name).toBe(dom[name]);
    }
  });
});
