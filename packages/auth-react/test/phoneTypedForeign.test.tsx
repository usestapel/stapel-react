/**
 * Typed digits never take another country's dial code: that needs a `+`, a
 * paste or an autofill. The field asks instead, and changes only when told to.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { setupServer } from "msw/node";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import type { ReactElement } from "react";
import { getCountries, getCountryCallingCode } from "libphonenumber-js/min";
import type { CountryCode } from "libphonenumber-js/min";
import examples from "libphonenumber-js/examples.mobile.json";
import { isKnownPhone, phoneProblem, usePhoneEntry } from "../src/phone.js";
import type { PhoneEntry } from "../src/phone.js";
import { I18nProvider, createI18n } from "@stapel/core";
import { AuthPanel } from "../src/default/index.js";
import { registerAuthI18n } from "../src/i18n/keys.js";
import { openPhone, phoneField, serve, submit, wrap } from "./entryHarness.js";
import { backspace, caretAfterDigit, paste, selectAll, typeText } from "./typing.js";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());

const at = (defaultCountry: string): { phone: { defaultCountry: string } } => ({ phone: { defaultCountry } });
const pause = (): Promise<unknown> => act(() => new Promise((resolve) => setTimeout(resolve, 60)));
const shown = (field: HTMLInputElement): string => field.value.replace(/[^\d+]/g, "");
const HINT = "Number of another country? Start with +";
const question = (): HTMLElement | null => screen.queryByRole("button", { name: /^Is this \+/ });

describe("a typed foreign number", () => {
  it.each([
    ["RU", "380671234567", "+380671234567", "Is this +380 67 123 4567?"],
    ["US", "447911123456", "+447911123456", "Is this +44 7911 123456?"],
    ["TT", "86873495758", "+86873495758", "Is this +86 873 495 758?"],
  ])("%s, %s: refused with what to do, taken only when the question is pressed", async (country, text, e164, name) => {
    const wire = serve(server);
    const field = await openPhone(at(country));
    const before = field.value;
    typeText(field, text);
    expect(shown(field)).toBe(before + text);
    await screen.findByText(HINT);
    expect(screen.queryByText("This phone number has too many digits.")).toBeNull();
    submit();
    await pause();
    expect(wire.requested).toEqual([]);

    const button = question();
    if (button === null) throw new Error("no question");
    if (country !== "TT") expect(button.textContent).toBe(name);
    expect(button.tabIndex).toBe(0);
    expect(button.getAttribute("type")).toBe("button");
    const region = field.closest(".ant-form-item")?.querySelector("[role=status]");
    if (region == null) throw new Error("no live region");
    // The region says the question and holds no control.
    expect(region.textContent).toBe(button.textContent);
    expect(region.contains(button) || region.querySelector("button") !== null).toBe(false);
    const said: string[] = [];
    new MutationObserver(() => said.push(region.textContent ?? "")).observe(region, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    fireEvent.click(button);
    expect(shown(field)).toBe(e164);
    expect(document.activeElement).toBe(field);
    await pause();
    expect(new Set(said).size).toBe(1);
    expect(said[0]).toMatch(/^Country changed to .+ \(\+\d+\)\.$/);
    expect(question()).toBeNull();
    expect(screen.queryByText(HINT)).toBeNull();
    submit();
    await waitFor(() => expect(wire.requested).toEqual([{ phone: e164 }]));
  });

  it("an unfinished one gets the hint and no question", async () => {
    serve(server);
    const field = await openPhone(at("RU"));
    typeText(field, "38067123456");
    await screen.findByText(HINT);
    expect(question()).toBeNull();
  });

  it("the question goes away with the next edit that makes it wrong", async () => {
    serve(server);
    const field = await openPhone(at("RU"));
    typeText(field, "380671234567");
    expect(question()).not.toBeNull();
    typeText(field, "8");
    expect(question()).toBeNull();
    selectAll(field);
    typeText(field, "9000000000");
    expect(shown(field)).toBe("+79000000000");
    expect(question()).toBeNull();
  });

  it.each([
    ["RU", "9161234567" + "8", "a digit after a whole national number"],
    ["RU", "+7 900 000 00 00 12", "an explicit + already there"],
    ["US", "2125550123 ext. 45", "an extension"],
    ["US", "2125550123 # 45", "an extension"],
  ])("%s, %s: %s is only too long", async (country, text) => {
    serve(server);
    const field = await openPhone(at(country));
    typeText(field, text);
    await screen.findByText("This phone number has too many digits.");
    expect(screen.queryByText(HINT)).toBeNull();
    expect(question()).toBeNull();
  });

  it("the message is said once on submit where the length may still be unfinished", async () => {
    serve(server);
    const field = await openPhone(at("RU"));
    typeText(field, "201001234567");
    await screen.findByText(HINT);
    submit();
    await pause();
    expect(screen.getAllByText(HINT)).toHaveLength(1);
    expect(question()?.textContent).toBe("Is this +20 10 01234567?");
  });

  it("a + typed before the digits takes them as they are", async () => {
    serve(server);
    const field = await openPhone(at("RU"));
    typeText(field, "380671234567");
    caretAfterDigit(field, 1);
    typeText(field, "+");
    expect(shown(field)).toBe("+380671234567");
    expect(screen.getByRole("status").textContent).toBe("Country changed to Ukraine (+380).");
  });

  it("a + typed before refused digits brings back an 8 taken for the trunk prefix", async () => {
    serve(server);
    const field = await openPhone(at("RU"));
    typeText(field, "8801671234567");
    caretAfterDigit(field, 1);
    typeText(field, "+");
    expect(shown(field)).toBe("+8801671234567");
  });

  it("a + typed before a number that can be sent does not", async () => {
    serve(server);
    const field = await openPhone(at("RU"));
    typeText(field, "88416090603");
    const before = shown(field);
    caretAfterDigit(field, 1);
    typeText(field, "+");
    expect(shown(field)).toBe(before);
  });

  it("the trunk prefix is taken off once: a stray digit after a landline is refused", async () => {
    const wire = serve(server);
    const field = await openPhone(at("RU"));
    typeText(field, "88416090603");
    expect(shown(field)).toBe("+78416090603");
    typeText(field, "0");
    expect(shown(field)).toBe("+7884160906030");
    await screen.findByText("This phone number has too many digits.");
    submit();
    await pause();
    expect(wire.requested).toEqual([]);
    backspace(field);
    submit();
    await waitFor(() => expect(wire.requested).toEqual([{ phone: "+78416090603" }]));
  });

  it("a + typed before a finished national number changes nothing", async () => {
    serve(server);
    const field = await openPhone(at("RU"));
    typeText(field, "9000000000");
    caretAfterDigit(field, 0);
    typeText(field, "+");
    expect(shown(field)).toBe("+79000000000");
  });

  it("typed with its + from the start, or pasted, it is accepted", async () => {
    serve(server);
    const field = await openPhone(at("RU"));
    typeText(field, "+380671234567");
    expect(shown(field)).toBe("+380671234567");
    selectAll(field);
    paste(field, "380671234567");
    expect(shown(field)).toBe("+380671234567");
    expect(question()).toBeNull();
  });

  it.each([
    ["RU", "77710009998", "+77710009998"],
    ["RU", "7710009998", "+77710009998"],
    ["US", "6135550123", "+16135550123"],
    ["US", "16135550123", "+16135550123"],
  ])("a country that shares the dial code is typed freely: %s, %s", async (country, text, e164) => {
    serve(server);
    const field = await openPhone(at(country));
    typeText(field, text);
    expect(shown(field)).toBe(e164);
    expect(question()).toBeNull();
  });
});

describe("a foreign number the default country takes for its own", () => {
  it.each([
    ["DE", "79675956408", "+4979675956408", "+79675956408"],
    ["AT", "4915123456789", "+434915123456789", "+4915123456789"],
    ["BR", "34612345678", "+5534612345678", "+34612345678"],
  ])("%s, %s: the default country wins, and the field asks", async (country, text, own, abroad) => {
    const wire = serve(server);
    const field = await openPhone(at(country));
    for (const put of [paste, typeText]) {
      selectAll(field);
      put(field, text);
      expect(shown(field)).toBe(own);
      expect(question()?.textContent?.replace(/[^\d+]/g, "")).toBe(abroad);
    }
    const button = question();
    if (button !== null) fireEvent.click(button);
    expect(shown(field)).toBe(abroad);
    submit();
    await waitFor(() => expect(wire.requested).toEqual([{ phone: abroad }]));
  });

  it.each([
    ["DE", "15143626931"],
    ["DE", "015143626931"],
    ["AT", "6641234567"],
    ["BR", "11961234567"],
    ["US", "2018043051"],
    ["TR", "5015912206"],
    ["RU", "9593932454"],
    ["US", "6135550123"],
  ])("%s, %s: an ordinary national number is not asked about", async (country, text) => {
    serve(server);
    const field = await openPhone(at(country));
    for (const key of text) {
      typeText(field, key);
      expect(question(), field.value).toBeNull();
    }
    selectAll(field);
    paste(field, text);
    expect(question()).toBeNull();
  });
});

describe("a number under +7 is known only by a code in use", () => {
  it.each([
    ["KZ", "77564630530", false],
    ["KZ", "7564630530", false],
    ["KZ", "87564630530", false],
    ["KZ", "+77564630530", false],
    ["RU", "+77564630530", false],
    ["RU", "+78431234567", true],
    ["KZ", "77710009998", true],
  ] as const)("%s, %s: known %s", async (country, text, isKnown) => {
    serve(server);
    const field = await openPhone(at(country));
    for (const put of [typeText, paste]) {
      selectAll(field);
      put(field, text);
      expect(isKnownPhone(shown(field))).toBe(isKnown);
    }
    if (text === "77564630530") await screen.findByText("This phone number has too many digits.");
    else if (!isKnown) await screen.findByText(/Unusual number/);
    else {
      await pause();
      expect(screen.queryByText(/too many digits|Unusual number/)).toBeNull();
    }
  });
});

describe("the line under the field", () => {
  it("survives a malformed locale", async () => {
    serve(server);
    const i18n = createI18n({ locale: "en_US" });
    registerAuthI18n(i18n);
    i18n.registerBundle("en_US", i18n.getBundle("en"));
    render(wrap(<I18nProvider i18n={i18n}><AuthPanel mode="light" /></I18nProvider>, at("RU")));
    const field = await phoneField();
    paste(field, "+380671234567");
    expect(shown(field)).toBe("+380671234567");
    expect(field.closest(".ant-form-item")?.querySelector("[role=status]")?.textContent).toBe("Country changed to +380.");
  });

  it("is cleared when the host sets another value", () => {
    let set: (value: string) => void = () => undefined;
    let switched: PhoneEntry["switched"] = null;
    function Host(): ReactElement {
      const [value, setValue] = useState("");
      set = setValue;
      const phone = usePhoneEntry({ country: "RU", value, onChange: setValue });
      ({ switched } = phone);
      return <input aria-label="phone" {...phone.input} />;
    }
    render(<Host />);
    paste(screen.getByLabelText<HTMLInputElement>("phone"), "+380671234567");
    expect(switched).not.toBeNull();
    act(() => set(""));
    expect(switched).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>("phone").value).toBe("+7");
  });

  it.each([typeText, paste])("digits after a + stay international after Backspace to the code", (put) => {
    let value = "";
    function Host(): ReactElement {
      const phone = usePhoneEntry({ country: "AT", value, onChange: (next) => (value = next) });
      const [, again] = useState(0);
      return <input aria-label="phone" {...phone.input} onKeyUp={() => again((n) => n + 1)} />;
    }
    render(<Host />);
    const field = screen.getByLabelText<HTMLInputElement>("phone");
    selectAll(field);
    put(field, "+435");
    fireEvent.keyUp(field);
    backspace(field);
    fireEvent.keyUp(field);
    expect(field.value).toBe("+43");
    typeText(field, "4353861921");
    expect(shown(field)).toBe("+434353861921");
  });
});

describe("typing or insertion, by the event", () => {
  const setNative = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  const FOREIGN = "380671234567";
  type Fill = (field: HTMLInputElement) => void;
  /** A cancelable `beforeinput`; true when the field took it over. */
  const announce = (field: HTMLInputElement, inputType: string, data: string | null): boolean =>
    !field.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType, data }));
  const result = (field: HTMLInputElement, value: string, event: Event): void => {
    setNative?.call(field, value);
    field.dispatchEvent(event);
  };
  const input = (inputType: string, data: string | null = null): InputEvent =>
    new InputEvent("input", { bubbles: true, inputType, data });

  const INSERTIONS: readonly (readonly [string, Fill])[] = [
    ["insertFromPaste", (field) => announce(field, "insertFromPaste", FOREIGN)],
    ["insertFromDrop", (field) => announce(field, "insertFromDrop", FOREIGN)],
    ["insertReplacementText with data", (field) => announce(field, "insertReplacementText", FOREIGN)],
    [
      "insertReplacementText that says nothing beforehand",
      (field) => {
        expect(announce(field, "insertReplacementText", null)).toBe(false);
        result(field, FOREIGN, input("insertReplacementText"));
      },
    ],
    ["insertText of a whole number (suggestion bar, contact)", (field) => announce(field, "insertText", FOREIGN)],
    ["a plain input event with a new value (browser autofill)", (field) => result(field, FOREIGN, new Event("input", { bubbles: true }))],
    ["an input event with an empty inputType", (field) => result(field, FOREIGN, input(""))],
  ];
  it.each(INSERTIONS)("insertion: %s", async (_name, fill) => {
    serve(server);
    const field = await openPhone(at("RU"));
    act(() => {
      field.focus();
      field.setSelectionRange(field.value.length, field.value.length);
      fill(field);
    });
    expect(shown(field)).toBe("+380671234567");
    expect(question()).toBeNull();
  });

  const KEYS: readonly (readonly [string, (field: HTMLInputElement, key: string) => void])[] = [
    ["insertText per key", (field, key) => announce(field, "insertText", key)],
    ["insertText that cannot be cancelled", (field, key) => result(field, field.value + key, input("insertText", key))],
  ];
  it.each(KEYS)("typing: %s", async (_name, press) => {
    serve(server);
    const field = await openPhone(at("RU"));
    act(() => field.focus());
    for (const key of FOREIGN) act(() => press(field, key));
    expect(shown(field)).toBe("+7380671234567");
    expect(question()).not.toBeNull();
  });
});

describe("every country's number typed under another default country", () => {
  const COUNTRIES = getCountries();
  const LISTED = "RU KZ UA BY UZ KG AM GE DE US GB TR AE IN BR ID".split(" ") as CountryCode[];

  function typed(country: CountryCode, text: string): { value: string; phone: PhoneEntry } {
    let value = "";
    let phone: PhoneEntry | undefined;
    function Field(): ReactElement {
      const [now, setNow] = useState("");
      phone = usePhoneEntry({
        country,
        value: now,
        onChange: (next) => {
          value = next;
          setNow(next);
        },
      });
      return <input {...phone.input} />;
    }
    const { container, unmount } = render(<Field />);
    const field = container.querySelector("input");
    if (field === null || phone === undefined) throw new Error("no field");
    typeText(field, text);
    unmount();
    return { value, phone };
  }

  it("the dial code never changes; a refused number is always asked about", () => {
    const wrong: string[] = [];
    const count = { "refused and asked": 0, "warned and asked": 0, "warned only": 0, "unfinished": 0, "national number": 0, "national number, asked": 0 };
    for (const country of LISTED) {
      const dial = getCountryCallingCode(country);
      for (const other of COUNTRIES) {
        const code = getCountryCallingCode(other);
        const text = code + examples[other];
        if (code === dial) continue;
        const { value, phone } = typed(country, text);
        const row = `${country}: ${text} -> ${value}`;
        if (!value.startsWith(`+${dial}`)) wrong.push(row);
        const asked = phone.suggestion;
        if (asked !== null && asked.e164 !== `+${text}`) wrong.push(`${row}, asks ${asked.e164}`);
        const problem = phoneProblem(value);
        if (problem === "too_long") {
          if (asked === null) wrong.push(`${row}: refused, not asked`);
          else count["refused and asked"] += 1;
        } else if (problem !== null) count[asked === null ? "unfinished" : "refused and asked"] += 1;
        else if (isKnownPhone(value)) {
          count[asked === null ? "national number" : "national number, asked"] += 1;
        } else count[asked === null ? "warned only" : "warned and asked"] += 1;
      }
    }
    console.info(`foreign numbers typed without +: ${JSON.stringify(count)}`);
    expect(wrong).toEqual([]);
  }, 180_000);
});
