/** Number and code entry cases that a handful of countries does not show. */
import { StrictMode, useState } from "react";
import type { ReactElement } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AuthPanel } from "../src/default/index.js";
import { MfaEnrollPanel } from "../src/default/FirstLoginPanels.js";
import { TotpManager } from "../src/default/security/TotpManager.js";
import { phoneProblem, usePhoneCountry, usePhoneEntry } from "../src/phone.js";
import { codeCells, openPhone, phoneField, serve, submit, wrap } from "./entryHarness.js";
import { BASE, capabilitiesDoc, testUser } from "./helpers.js";
import { backspace, paste, selectAll, typeText } from "./typing.js";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  vi.restoreAllMocks();
});
afterAll(() => server.close());

type How = "type" | "paste";
const put = { type: typeText, paste };
const pause = (): Promise<unknown> => act(() => new Promise((resolve) => setTimeout(resolve, 60)));
const at = (defaultCountry: string): { phone: { defaultCountry: string } } => ({ phone: { defaultCountry } });
const UNKNOWN = /Unusual number/;

describe("sent as the number that was entered", () => {
  it.each<[string, How, string, string]>([
    ["TT", "type", "8682935207", "+18682935207"],
    ["BR", "paste", "(55) 99999-9999", "+5555999999999"],
    ["BR", "type", "5511912345678", "+5511912345678"],
    ["AU", "paste", "0011 44 7911 123456", "+447911123456"],
    ["AU", "type", "0011447911123456", "+447911123456"],
    ["JP", "type", "01012025550123", "+12025550123"],
    ["US", "type", "011447911123456", "+447911123456"],
    ["RU", "paste", "8 473 123 45 67", "+74731234567"],
    ["RU", "type", "8 473 123 45 67", "+74731234567"],
    ["KZ", "type", "7 771 000 99 98", "+77710009998"],
    ["DE", "type", "4915123456789", "+4915123456789"],
    ["ID", "type", "62812345678", "+62812345678"],
    ["XK", "paste", "38343201234", "+38343201234"],
  ])("%s, %s %s", async (country, how, text, e164) => {
    const wire = serve(server);
    const field = await openPhone(at(country));
    put[how](field, text);
    expect(field.value.replace(/[^\d+]/g, "")).toBe(e164);
    submit();
    await waitFor(() => expect(wire.requested).toEqual([{ phone: e164 }]));
  });

  it.each([
    ["+1 202 555 0123 ext. 45", "+12025550123"],
    ["tel:+1-202-555-0123;ext=5", "+12025550123"],
    ["8 900 123 45 67 \u0434\u043e\u0431. 12", "+79001234567"],
    ["\u096E \u096F\u0966\u0966 \u0966\u0966\u0966 \u0966\u0966 \u0966\u0966", "+79000000000"],
    ["\uFF18\uFF19\uFF10\uFF10\uFF10\uFF10\uFF10\uFF10\uFF10\uFF10\uFF10", "+79000000000"],
  ])("RU, paste %s", async (text, e164) => {
    const wire = serve(server);
    paste(await openPhone(at("RU")), text);
    submit();
    await waitFor(() => expect(wire.requested).toEqual([{ phone: e164 }]));
  });

  it("an unfinished number stays marked after blur, until it is edited", async () => {
    serve(server);
    const field = await openPhone(at("RU"));
    typeText(field, "90000");
    submit();
    await screen.findByText("Enter the full phone number.");
    fireEvent.blur(field);
    await pause();
    expect(screen.queryByText("Enter the full phone number.")).not.toBeNull();
    expect(field.getAttribute("aria-invalid")).toBe("true");
    typeText(field, "0");
    await waitFor(() => expect(field.getAttribute("aria-invalid")).not.toBe("true"));
  });

  it("a digit too many is kept, refused and not sent", async () => {
    const wire = serve(server);
    const field = await openPhone(at("RU"));
    typeText(field, "84312345678");
    expect(field.value.replace(/\D/g, "")).toBe("784312345678");
    submit();
    // 84 is also a country's code, so the field says how to enter one.
    await screen.findByText("Number of another country? Start with +");
    await pause();
    expect(wire.requested).toEqual([]);
  });
});

describe("a possible number the metadata does not know", () => {
  it.each(["+32159212696", "+635493852564", "+972273167065"])("%s is warned about and sent", async (number) => {
    const wire = serve(server);
    const field = await openPhone(at("US"));
    paste(field, number);
    expect(phoneProblem(number)).toBeNull();
    await screen.findByText(UNKNOWN);
    submit();
    await waitFor(() => expect(wire.requested).toEqual([{ phone: number }]));
  });

  it("typed: the warning is there before Enter", async () => {
    const wire = serve(server);
    const field = await openPhone(at("US"));
    typeText(field, "+32159212696");
    await screen.findByText(UNKNOWN);
    expect(wire.requested).toEqual([]);
    const { form } = field;
    if (form !== null) fireEvent.submit(form);
    await waitFor(() => expect(wire.requested).toEqual([{ phone: "+32159212696" }]));
  });

  it.each([
    ["error.400.invalid_phone", "Invalid phone number"],
    ["error.400.invalid_phone_format", "Invalid phone number format"],
  ])("refused by the server with %s: said at the field, which keeps the number", async (code, copy) => {
    serve(server);
    server.use(
      http.post(`${BASE}/phone/request/`, () =>
        HttpResponse.json({ status: 400, error: code, localizable_error: code, params: {} }, { status: 400 })
      )
    );
    const field = await openPhone(at("US"));
    paste(field, "+32159212696");
    await screen.findByText(UNKNOWN);
    submit();
    const message = await screen.findByText(copy);
    const now = await phoneField();
    expect(now.closest(".ant-form-item")?.contains(message)).toBe(true);
    expect(now.value.replace(/\D/g, "")).toBe("32159212696");
    expect(now.disabled || now.readOnly).toBe(false);
    selectAll(now);
    typeText(now, "2");
    expect(now.value).toBe("+1 2");
  });

  it("a known number is not warned about", async () => {
    serve(server);
    const field = await openPhone(at("US"));
    typeText(field, "2125550123");
    fireEvent.blur(field);
    await pause();
    expect(screen.queryByText(UNKNOWN)).toBeNull();
  });
});

describe("a country taken from the browser locale", () => {
  it.each([
    ["8682935207", "+18682935207"],
    ["+4915123456789", "+4915123456789"],
  ])("en-TT, no project setting: typing %s", async (text, e164) => {
    vi.spyOn(navigator, "language", "get").mockReturnValue("en-TT");
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-TT"]);
    const wire = serve(server);
    const field = await openPhone();
    expect(field.value).toBe("+1");
    typeText(field, text);
    submit();
    await waitFor(() => expect(wire.requested).toEqual([{ phone: e164 }]));
  });
});

describe("a change of country", () => {
  /** Every text the live region has shown, in order. */
  function announcements(field: HTMLInputElement): string[] {
    const region = field.closest(".ant-form-item")?.querySelector("[role=status]");
    if (region == null) throw new Error("no live region");
    const said: string[] = [];
    new MutationObserver(() => said.push(region.textContent ?? "")).observe(region, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    return said;
  }

  it("shows the other dial code and says so once; switching back says so again", async () => {
    serve(server);
    const field = await openPhone(at("RU"));
    const said = announcements(field);
    expect(field.value).toBe("+7");
    // Too long for Russia, a number in the United States.
    paste(field, "12125550123");
    expect(field.value).toBe("+1 212 555 0123");
    await pause();
    expect(said).toEqual(["Country changed to United States (+1)."]);
    backspace(field);
    typeText(field, "4");
    await pause();
    expect(said).toHaveLength(1);
    selectAll(field);
    typeText(field, "9000000000");
    expect(field.value).toBe("+7 900 000 00 00");
    await pause();
    expect(said).toEqual(["Country changed to United States (+1).", "Country changed to Russia (+7)."]);
  });

  it("typed after a + as well", async () => {
    serve(server);
    const field = await openPhone(at("US"));
    const said = announcements(field);
    typeText(field, "+447911123456");
    expect(field.value).toBe("+44 7911 123456");
    await pause();
    expect(said).toEqual(["Country changed to +44."]);
  });

  it.each(["9000000000", "89000000000", "79000000000", "+79000000000"])(
    "nothing is said while the country stays: %s",
    async (text) => {
      serve(server);
      const field = await openPhone(at("RU"));
      const said = announcements(field);
      typeText(field, text);
      await pause();
      expect(said).toEqual([]);
    }
  );
});

describe("the field in a host's own markup", () => {
  function HostField(props: { value: string; onChange: (value: string) => void }): ReactElement {
    const phone = usePhoneEntry({ country: usePhoneCountry(), ...props });
    return <input aria-label="phone" {...phone.input} />;
  }

  it("emits a prefill that is not E.164 as E.164, once", async () => {
    const onChange = vi.fn();
    const { rerender } = render(wrap(<HostField value="8 900 000 00 00" onChange={onChange} />, at("RU")));
    expect(screen.getByLabelText<HTMLInputElement>("phone").value).toBe("+7 900 000 00 00");
    await waitFor(() => expect(onChange.mock.calls.map(([value]) => value as string)).toEqual(["+79000000000"]));
    rerender(wrap(<HostField value="8 900 000 00 00" onChange={onChange} />, at("RU")));
    await pause();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("emits a prefill once to a host that re-renders without storing it, and under StrictMode", async () => {
    const calls: string[] = [];
    function Forgetful(): ReactElement {
      const [, again] = useState(0);
      return (
        <HostField
          value="8 900 000 00 00"
          onChange={(value) => {
            calls.push(value);
            if (calls.length < 50) again((count) => count + 1);
          }}
        />
      );
    }
    render(<StrictMode>{wrap(<Forgetful />, at("RU"))}</StrictMode>);
    await pause();
    expect(calls).toEqual(["+79000000000"]);
  });

  it("reads an unedited prefill again when the country arrives late", async () => {
    const calls: string[] = [];
    let arrive: (country: string) => void = () => undefined;
    function Late(): ReactElement {
      const [country, setCountry] = useState("US");
      const [value, setValue] = useState("8 900 000 00 00");
      arrive = setCountry;
      const phone = usePhoneEntry({
        country,
        value,
        onChange: (next) => {
          calls.push(next);
          setValue(next);
        },
      });
      return <input aria-label="phone" {...phone.input} />;
    }
    render(<Late />);
    act(() => arrive("RU"));
    await pause();
    expect(screen.getByLabelText<HTMLInputElement>("phone").value).toBe("+7 900 000 00 00");
    expect(calls).toEqual(["+79000000000"]);
  });

  it("takes a result that announces no edit beforehand", () => {
    const onChange = vi.fn();
    render(wrap(<HostField value="" onChange={onChange} />, at("RU")));
    const field = screen.getByLabelText<HTMLInputElement>("phone");
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    act(() => {
      setValue?.call(field, "+79000000000");
      field.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText" }));
    });
    expect(onChange.mock.lastCall?.[0]).toBe("+79000000000");
  });
});

describe("codes in another script", () => {
  const ARABIC = "\u0661\u0662\u0663\u0664\u0665\u0666";
  const DEVANAGARI = "\u0967\u0968\u0969\u096A\u096B\u096C";
  const FULL_WIDTH = "\uFF11\uFF12\uFF13\uFF14\uFF15\uFF16";
  const PERSIAN = "\u06F1\u06F2\u06F3\u06F4\u06F5\u06F6";

  it.each<[How, string]>([["paste", ARABIC], ["type", ARABIC], ["paste", PERSIAN], ["type", DEVANAGARI], ["paste", FULL_WIDTH]])(
    "%s %s in the code cells, sent once under StrictMode",
    async (how, text) => {
      const wire = serve(server);
      render(<StrictMode>{wrap(<AuthPanel mode="light" />, at("RU"))}</StrictMode>);
      await screen.findByRole("tab", { name: "Phone" });
      typeText(await phoneField(), "9000000000");
      submit();
      const [first] = await codeCells(6);
      if (first === undefined) throw new Error("no cell");
      put[how](first, text);
      await waitFor(() => expect(wire.verified).toHaveLength(1));
      expect(wire.verified[0]).toMatchObject({ code: "123456" });
      await pause();
      expect(wire.verified).toHaveLength(1);
    }
  );

  it.each([ARABIC, DEVANAGARI, FULL_WIDTH])("%s in the authenticator field", async (text) => {
    serve(server, {
      verify: () => HttpResponse.json({ status: "TOTP_REQUIRED", challenge_token: "c", expires_in: 300 }),
    });
    typeText(await openPhone(at("RU")), "9000000000");
    submit();
    const [first] = await codeCells(6);
    if (first !== undefined) paste(first, "123456");
    const field = await screen.findByLabelText<HTMLInputElement>("Enter your 6-digit code");
    fireEvent.change(field, { target: { value: text } });
    expect(field.value).toBe("123456");
  });
});

describe("the code group is named after what it asks for", () => {
  it("authenticator enrolment in the settings", async () => {
    server.use(
      http.get(`${BASE}/capabilities/`, () =>
        HttpResponse.json(capabilitiesDoc({ passkey: false, sso: false }) as object)
      ),
      http.get(`${BASE}/me/`, () => HttpResponse.json(testUser())),
      http.get(`${BASE}/security/status/`, () =>
        HttpResponse.json({
          totp: { is_enabled: false, backup_codes_remaining: 0 },
          sessions: { active_count: 1 },
          passkeys: { count: 0 },
        })
      ),
      http.get(`${BASE}/totp/change/delayed/status/`, () => HttpResponse.json({ has_pending_change: false })),
      http.post(`${BASE}/totp/setup/`, () =>
        HttpResponse.json({ secret: "JBSWY3DPEHPK3PXP", qr_uri: "otpauth://totp/demo", expires_in: 300 })
      )
    );
    render(wrap(<TotpManager />));
    fireEvent.click(await screen.findByRole("button", { name: "Set up" }));
    await codeCells(6);
    expect(screen.getByRole("group", { name: "Enter the 6-digit code" })).toBeDefined();
  });

  it("authenticator enrolment at the first sign-in", async () => {
    server.use(
      http.get(`${BASE}/capabilities/`, () =>
        HttpResponse.json(capabilitiesDoc({ passkey: false, sso: false }) as object)
      ),
      http.post(`${BASE}/mfa/enroll/exchange/`, () =>
        HttpResponse.json({ status: "MFA_ENROLL_SESSION", access: "enroll-access", expires_in: 3600 })
      ),
      http.post(`${BASE}/totp/setup/`, () =>
        HttpResponse.json({ secret: "JBSWY3DPEHPK3PXP", qr_uri: "otpauth://totp/demo", expires_in: 300 })
      )
    );
    render(wrap(<MfaEnrollPanel challengeToken="c" />));
    await codeCells(6);
    expect(screen.getByRole("group", { name: "Enter the 6-digit code" })).toBeDefined();
  });
});
