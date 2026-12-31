/**
 * `videoSystemLine` in `@stapel/chat-react`'s `slots.systemLine`. Neither
 * package imports the other, so this file is where the two meet: the
 * assignment below is the type check, and chat's own wording function is run
 * with it for the result.
 */
import { describe, expect, it } from "vitest";
import { createI18n } from "@stapel/core";
import { systemLineWords } from "../../chat-react/src/model/systemLines.js";
import type { ChatSystemLineSlot } from "../../chat-react/src/model/slots.js";
import { registerVideoI18n, videoSystemLine } from "../src/index.js";
import { registerVideoI18nEs } from "../src/i18n/es.js";
import { registerVideoI18nRu } from "../src/i18n/ru.js";

const slot: ChatSystemLineSlot = videoSystemLine;

function worded(locale: "en" | "ru" | "es", body: string): string | null {
  const engine = createI18n({ locale });
  registerVideoI18n(engine);
  if (locale === "ru") registerVideoI18nRu(engine);
  if (locale === "es") registerVideoI18nEs(engine);
  return systemLineWords(
    body,
    {
      t: (key, params) => engine.t(key, params),
      tPlural: (key) => key,
      // The call's line names nobody: a private and a group conversation read alike.
      conversation: undefined,
      nameOf: () => null,
    },
    slot
  );
}

describe("the call's line in a chat", () => {
  it.each([
    ["en", "Missed call", "Call declined", "Call · 3:08"],
    ["ru", "Пропущенный звонок", "Звонок отклонён", "Звонок · 3:08"],
    ["es", "Llamada perdida", "Llamada rechazada", "Llamada · 3:08"],
  ] as const)("words the three codes in %s", (locale, missed, declined, ended) => {
    expect(worded(locale, "video.call.missed")).toBe(missed);
    expect(worded(locale, "video.call.declined")).toBe(declined);
    expect(worded(locale, "video.call.ended:188")).toBe(ended);
  });

  it("counts hours, and draws no clock without a number", () => {
    expect(worded("en", "video.call.ended:3723")).toBe("Call · 1:02:03");
    expect(worded("en", "video.call.ended")).toBe("Call");
    expect(worded("en", "video.call.ended:soon")).toBe("Call");
  });

  it("has no words, not the key, on an engine without this package's bundles", () => {
    for (const marker of ["video.call.missed", "video.call.declined", "video.call.ended"]) {
      expect(videoSystemLine({ marker, argument: "188", t: (key) => key })).toBeNull();
    }
  });

  it("answers null for any other code", () => {
    for (const marker of ["video.call.failed", "video.call.ended.x", "app.order.paid"]) {
      expect(videoSystemLine({ marker, argument: null, t: (key) => key })).toBeNull();
    }
  });
});
