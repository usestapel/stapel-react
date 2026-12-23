/** The flag in front of the phone field: opted in with `phone.flag`, decided by the typed prefix. */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { setupServer } from "msw/node";
import { render, renderHook, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import type { ReactNode } from "react";
import { AuthPanel } from "../src/default/index.js";
import { OtpPanel } from "../src/default/panels.js";
import { usePhoneEntry } from "../src/phone.js";
import { openPhone, phoneField, serve, wrap } from "./entryHarness.js";
import type { RuntimeExtras } from "./entryHarness.js";
import { backspace, paste, selectAll, typeText } from "./typing.js";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const on = (defaultCountry = "RU"): RuntimeExtras => ({ phone: { flag: true, defaultCountry } });
const box = (): HTMLElement | null => document.querySelector<HTMLElement>("[data-phone-flag]");
const shows = async (iso2: string): Promise<void> => {
  await waitFor(() => expect(box()?.dataset["phoneFlag"]).toBe(iso2));
};

describe("the flag follows the typed prefix", () => {
  it("is Russia for +79 and Kazakhstan for +77, in the same input", async () => {
    serve(server);
    const field = await openPhone(on());
    typeText(field, "912");
    await shows("RU");
    expect(screen.getByRole("img", { name: "Russia" }).textContent).toBe("\u{1F1F7}\u{1F1FA}");
    selectAll(field);
    typeText(field, "+7707");
    await shows("KZ");
    expect(screen.getByRole("img", { name: "Kazakhstan" }).textContent).toBe("\u{1F1F0}\u{1F1FF}");
    expect(await phoneField()).toBe(field);
  });

  it("turns into a globe when the code is erased", async () => {
    serve(server);
    const field = await openPhone(on());
    await shows("RU");
    expect(box()?.style.width).toBe("1.5em");
    backspace(field);
    expect(field.value).toBe("+");
    await shows("globe");
    expect(box()?.querySelector("svg")).not.toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
    expect(box()?.style.width).toBe("1.5em");
  });

  it.each([
    ["+1 212 555", "US"],
    ["+1 416 555", "CA"],
    ["+1 876 555", "JM"],
    ["+375 29", "BY"],
  ])("reads %s as %s", async (text, iso2) => {
    serve(server);
    const field = await openPhone(on());
    selectAll(field);
    typeText(field, text);
    await shows(iso2);
  });

  it("follows a pasted number", async () => {
    serve(server);
    const field = await openPhone(on());
    paste(field, "+998 90 123 45 67");
    await shows("UZ");
  });
});

/** The flag after every key. */
async function keyByKey(defaultCountry: string, keys: string): Promise<string[]> {
  serve(server);
  const field = await openPhone(on(defaultCountry));
  await shows(defaultCountry);
  return [...keys].map((key) => {
    typeText(field, key);
    return box()?.dataset["phoneFlag"] ?? "";
  });
}

describe("digits typed without a + are read in the default country", () => {
  it.each([
    ["RU", "79123456789"],
    ["KZ", "87071234567"],
    ["CA", "14165550123"],
    ["JM", "18765550123"],
    ["RU", "9123456789"],
    ["KZ", "7071234567"],
    ["CA", "4165550123"],
    ["DE", "015112345678"],
    ["GB", "07400123456"],
  ])("keeps %s at every key of %s", async (region, keys) => {
    expect(await keyByKey(region, keys)).toEqual([...keys].map(() => region));
  });

  it.each([
    ["RU", "87071234567", "KZ"],
    ["CA", "2125550123", "US"],
  ])("moves off %s only once %s is a number of %s", async (region, keys, iso2) => {
    const seen = await keyByKey(region, keys);
    expect(seen).toEqual([...keys].map((_, at) => (at === keys.length - 1 ? iso2 : region)));
  });

  it("reads digits after 00 as international", async () => {
    const seen = await keyByKey("RU", "0049");
    expect(seen.at(-1)).toBe("DE");
  });
});

describe("the default country settles a shared code of an international entry", () => {
  it("is Kazakhstan on a bare +7, and Russia once +79 is typed", async () => {
    serve(server);
    const field = await openPhone(on("KZ"));
    await shows("KZ");
    selectAll(field);
    typeText(field, "+7");
    await shows("KZ");
    typeText(field, "9");
    await shows("RU");
  });

  it("is Canada under +1 until the area code is typed", async () => {
    serve(server);
    const field = await openPhone(on("CA"));
    selectAll(field);
    typeText(field, "+121");
    await shows("CA");
    typeText(field, "2");
    await shows("US");
  });

  it("is taken from the headless entry's country", async () => {
    const hook = renderHook(() => usePhoneEntry({ country: "GG" }), {
      wrapper: ({ children }: { children: ReactNode }) => wrap(children, on()),
    });
    await waitFor(() => expect(hook.result.current.prefixCountry?.iso2).toBe("GG"));
  });
});

describe("the flag and the line under the field name one country", () => {
  const line = (): string => document.querySelector(".stapel-auth-phone-line")?.textContent ?? "";

  it.each([
    ["+447781123456", "GG", "Guernsey"],
    ["+5993181234", "BQ", "Caribbean Netherlands"],
    ["+262639012345", "YT", "Mayotte"],
    ["+18001852575", "DO", "Dominican Republic"],
  ])("for %s", async (number, iso2, name) => {
    serve(server);
    const field = await openPhone(on());
    selectAll(field);
    paste(field, number);
    await shows(iso2);
    expect(line()).toContain(name);
    expect(screen.getByRole("img", { name })).toBe(box());
  });

  it("back on the default country's code", async () => {
    serve(server);
    const field = await openPhone(on());
    selectAll(field);
    paste(field, "+447781123456");
    selectAll(field);
    paste(field, "+77071234567");
    await shows("KZ");
    expect(line()).toContain("Kazakhstan");
  });

  it("shows Kazakhstan for +76, where the library names no country", async () => {
    serve(server);
    const field = await openPhone(on());
    selectAll(field);
    paste(field, "+76001234567");
    await shows("KZ");
    expect(line()).toBe("");
  });
});

describe("the host's own images", () => {
  it("replace the emoji and the globe", async () => {
    serve(server);
    render(
      wrap(<AuthPanel mode="light" phoneFlagOverrides={{ RU: <i>ru.svg</i>, globe: <i>globe.svg</i> }} />, on())
    );
    await screen.findByRole("tab", { name: "Phone" });
    const field = await phoneField();
    await waitFor(() => expect(box()?.textContent).toBe("ru.svg"));
    backspace(field);
    await waitFor(() => expect(box()?.textContent).toBe("globe.svg"));
  });
});

describe("opted out", () => {
  it.each([
    ["unset", { phone: { defaultCountry: "RU" } }],
    ["false", { phone: { defaultCountry: "RU", flag: false } }],
  ])("draws nothing and leaves the input unwrapped (%s)", async (_, extras) => {
    serve(server);
    const field = await openPhone(extras);
    typeText(field, "912");
    expect(box()).toBeNull();
    expect(field.closest(".ant-input-affix-wrapper")).toBeNull();
    expect(field.parentElement?.classList.contains("ant-form-item-control-input-content")).toBe(true);
  });
});

describe("headless", () => {
  const under =
    (extras: RuntimeExtras) =>
    ({ children }: { children: ReactNode }) =>
      wrap(children, extras);

  it("puts the country of the prefix in the bag", async () => {
    const hook = renderHook(() => usePhoneEntry({ country: "KZ", value: "+77071234567" }), { wrapper: under(on()) });
    await waitFor(() => expect(hook.result.current.prefixCountry).toEqual({ iso2: "KZ", callingCode: "7" }));
  });

  it("leaves it undefined when the deployment has not asked", () => {
    const hook = renderHook(() => usePhoneEntry({ country: "KZ" }), { wrapper: under({}) });
    expect(hook.result.current.prefixCountry).toBeUndefined();
  });

  it("works with no auth provider", () => {
    const hook = renderHook(() => usePhoneEntry({ country: "KZ" }));
    expect(hook.result.current.prefixCountry).toBeUndefined();
  });
});

describe("server render", () => {
  it("draws the globe", () => {
    const html = renderToString(wrap(<OtpPanel channel="phone" />, on()));
    expect(html).toContain('data-phone-flag="globe"');
  });
});
