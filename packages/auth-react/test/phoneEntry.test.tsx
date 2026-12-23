/** Entering a phone number in the default skin: any common form in, one E.164 out. */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AdminUsersPanel } from "../src/default/admin/index.js";
import { PhoneChangePanel } from "../src/default/security/PhoneChangePanel.js";
import { openPhone, serve, submit, wrap } from "./entryHarness.js";
import type { RuntimeExtras } from "./entryHarness.js";
import { BASE, capabilitiesDoc, testUser } from "./helpers.js";
import { backspace, caretAfterDigit, del, digitsBeforeCaret, paste, selectAll, typeText } from "./typing.js";
import { cellNow } from "./codeCells.js";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  server.resetHandlers();
  vi.restoreAllMocks();
});
afterAll(() => server.close());

const country = (defaultCountry: string): RuntimeExtras => ({ phone: { defaultCountry } }) as RuntimeExtras;
const digits = (field: HTMLInputElement): string => field.value.replace(/\D/g, "");

function browserLocale(...languages: string[]): void {
  vi.spyOn(navigator, "language", "get").mockReturnValue(languages[0] ?? "");
  vi.spyOn(navigator, "languages", "get").mockReturnValue(languages);
}

describe("1. the + is never typed", () => {
  it("shows the default country's dial code and sends E.164 for typed national digits", async () => {
    const wire = serve(server);
    const field = await openPhone(country("RU"));
    expect(field.value).toBe("+7");
    typeText(field, "9000000000");
    submit();
    await waitFor(() => expect(wire.requested).toEqual([{ phone: "+79000000000" }]));
  });
});

describe("2. every common form is the same number", () => {
  const FORMS: ReadonlyArray<readonly [string, string, string]> = [
    ["RU", "+7 (900) 000-00-00", "+79000000000"],
    ["RU", "8 900 000 00 00", "+79000000000"],
    ["RU", "007 900 000 00 00", "+79000000000"],
    ["RU", "79000000000", "+79000000000"],
    ["RU", "900 000 0000", "+79000000000"],
    ["RU", "(900) 000-00-00", "+79000000000"],
    ["GB", "07911 123456", "+447911123456"],
    ["US", "1 (212) 555-0123", "+12125550123"],
  ];
  it.each(FORMS)("%s: pasting %s", async (region, text, e164) => {
    const wire = serve(server);
    const field = await openPhone(country(region));
    paste(field, text);
    submit();
    await waitFor(() => expect(wire.requested).toEqual([{ phone: e164 }]));
  });

  it.each(FORMS)("%s: typing %s", async (region, text, e164) => {
    const wire = serve(server);
    const field = await openPhone(country(region));
    typeText(field, text);
    submit();
    await waitFor(() => expect(wire.requested).toEqual([{ phone: e164 }]));
  });

  it.each([
    ["+49 1512 3456789", "+4915123456789"],
    ["0049 1512 3456789", "+4915123456789"],
  ])("pasting %s over a default of RU switches the country", async (text, e164) => {
    const wire = serve(server);
    const field = await openPhone(country("RU"));
    typeText(field, "900");
    paste(field, text);
    expect(field.value.startsWith("+49 ")).toBe(true);
    submit();
    await waitFor(() => expect(wire.requested).toEqual([{ phone: e164 }]));
  });
});

describe("3. where the default country comes from", () => {
  it("the project setting wins over the browser locale", async () => {
    browserLocale("en-GB");
    serve(server);
    expect((await openPhone(country("RU"))).value).toBe("+7");
  });

  it("the opted-in country lookup wins over the browser locale", async () => {
    browserLocale("en-GB");
    serve(server);
    const fetchImpl = vi.fn(() => Promise.resolve(new Response('{"country":"DE"}')));
    const field = await openPhone({
      phone: { lookup: { enabled: true, endpoint: "/geo", fetchImpl } },
    } as RuntimeExtras);
    await waitFor(() => expect(field.value).toBe("+49"));
  });

  it("the browser locale's region is the fallback", async () => {
    browserLocale("en-GB");
    serve(server);
    expect((await openPhone()).value).toBe("+44");
  });

  it("with no region anywhere the field starts at a bare +", async () => {
    browserLocale("ru", "en-US");
    const wire = serve(server);
    const field = await openPhone();
    expect(field.value).toBe("+");
    typeText(field, "79000000000");
    submit();
    await waitFor(() => expect(wire.requested).toEqual([{ phone: "+79000000000" }]));
  });
});

describe("4. the field itself", () => {
  it("is a telephone field to the browser", async () => {
    serve(server);
    const field = await openPhone(country("RU"));
    expect(field.type).toBe("tel");
    expect(field.getAttribute("autocomplete")).toBe("tel");
    expect(field.inputMode).toBe("tel");
  });

  it("keeps the caret on the same digit through edits in the middle", async () => {
    serve(server);
    const field = await openPhone(country("RU"));
    typeText(field, "9161234567");
    for (let at = 2; at <= 10; at += 1) {
      const before = digits(field);
      caretAfterDigit(field, at);
      backspace(field);
      expect(digits(field), `backspace at ${String(at)}`).toBe(before.slice(0, at - 1) + before.slice(at));
      expect(digitsBeforeCaret(field)).toBe(at - 1);
      typeText(field, before.charAt(at - 1));
      expect(digits(field)).toBe(before);
      expect(digitsBeforeCaret(field)).toBe(at);
    }
    caretAfterDigit(field, 4);
    del(field);
    expect(digits(field)).toBe("7916234567");
    expect(digitsBeforeCaret(field)).toBe(4);
  });

  it("Backspace runs through every separator down to the bare +", async () => {
    serve(server);
    const field = await openPhone(country("RU"));
    paste(field, "+79161234567");
    expect(field.value).toBe("+7 916 123 45 67");
    for (let left = 10; left >= 0; left -= 1) {
      backspace(field);
      expect(digits(field)).toHaveLength(left);
    }
    expect(field.value).toBe("+");
  });

  it("select-all and Delete starts over from the dial code", async () => {
    serve(server);
    const field = await openPhone(country("RU"));
    paste(field, "+4915123456789");
    selectAll(field);
    del(field);
    expect(field.value).toBe("+7");
  });

  it("an over-long paste is kept whole, refused with a reason and not sent", async () => {
    const wire = serve(server);
    const field = await openPhone(country("RU"));
    paste(field, "+7 900 000 00 00 12 34 56");
    expect(digits(field)).toBe("79000000000123456");
    await screen.findByText("This phone number has too many digits.");
    submit();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(wire.requested).toEqual([]);
  });

  it("an unfinished number is refused with a reason and not sent", async () => {
    const wire = serve(server);
    const field = await openPhone(country("RU"));
    typeText(field, "90000");
    submit();
    await screen.findByText("Enter the full phone number.");
    expect(wire.requested).toEqual([]);
  });

  it("browser autofill replaces the whole value", async () => {
    const wire = serve(server);
    const field = await openPhone(country("RU"));
    fireEvent.change(field, { target: { value: "89000000000" } });
    submit();
    await waitFor(() => expect(wire.requested).toEqual([{ phone: "+79000000000" }]));
  });
});

describe("5. every phone input of the skin is the same field", () => {
  it("the delayed change form", async () => {
    const sent: unknown[] = [];
    server.use(
      http.get(`${BASE}/capabilities/`, () =>
        HttpResponse.json(capabilitiesDoc({ passkey: false, sso: false, phone: true, delayedContactChange: true }) as object)
      ),
      http.get(`${BASE}/me/`, () => HttpResponse.json(testUser({ phone: "+79000000001" }))),
      http.get(`${BASE}/phone/change/delayed/status/`, () => HttpResponse.json({ has_pending_change: false })),
      http.post(`${BASE}/phone/change/delayed/request-new/`, async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json({ message: "sent" });
      })
    );
    render(wrap(<PhoneChangePanel />, country("RU")));
    fireEvent.click(await screen.findByRole("button", { name: "Change phone" }));
    fireEvent.click(await screen.findByRole("button", { name: "No access to your old phone?" }));
    const field = await screen.findByLabelText<HTMLInputElement>("New phone");
    expect(field.value).toBe("+7");
    paste(field, "8 (900) 000-00-00");
    fireEvent.click(screen.getByRole("button", { name: "Send code to new phone" }));
    await waitFor(() => expect(sent).toEqual([{ phone: "+79000000000" }]));
  });

  it("the instant change form", async () => {
    const sent: unknown[] = [];
    server.use(
      http.get(`${BASE}/capabilities/`, () =>
        HttpResponse.json(capabilitiesDoc({ passkey: false, sso: false, phone: true }) as object)
      ),
      http.get(`${BASE}/me/`, () => HttpResponse.json(testUser({ phone: "+79000000001" }))),
      http.get(`${BASE}/phone/change/delayed/status/`, () => HttpResponse.json({ has_pending_change: false })),
      http.post(`${BASE}/phone/change/*`, async ({ request }) => {
        const body: unknown = await request.json().catch(() => null);
        if (body !== null && typeof body === "object" && "phone" in body) sent.push(body.phone);
        return HttpResponse.json({ target: "•••", change_token: "tok", status: "ok" });
      })
    );
    render(wrap(<PhoneChangePanel />, country("RU")));
    fireEvent.click(await screen.findByRole("button", { name: "Change phone" }));
    fireEvent.click(await screen.findByRole("button", { name: "Send code" }));
    const cell = await waitFor(() => cellNow(0));
    fireEvent.input(cell, { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    const field = await screen.findByLabelText<HTMLInputElement>("New phone");
    expect(field.value).toBe("+7");
    typeText(field, "89000000000");
    fireEvent.click(screen.getByRole("button", { name: /code/i }));
    await waitFor(() => expect(sent).toContain("+79000000000"));
  });

  it("the operator's create-user form, where a phone stays optional", async () => {
    const sent: Array<{ phone: unknown }> = [];
    server.use(
      http.get(`${BASE}/capabilities/`, () =>
        HttpResponse.json(
          capabilitiesDoc({ passkey: false, sso: false, admin: { api: true, service_api_keys: false } }) as object
        )
      ),
      http.post(`${BASE}/admin-users/`, async ({ request }) => {
        sent.push((await request.json()) as { phone: unknown });
        return HttpResponse.json({ status: 400, error: "error.400.x", localizable_error: "x", params: {} }, { status: 400 });
      })
    );
    render(wrap(<AdminUsersPanel />, country("RU")));
    const field = await screen.findByLabelText<HTMLInputElement>("Phone");
    expect(field.value).toBe("+7");
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "a@b.com" } });
    const form = screen.getByTestId("admin-user-form");
    fireEvent.submit(form);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.phone).toBeNull();
    paste(field, "8 900 000 00 00");
    fireEvent.submit(form);
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]?.phone).toBe("+79000000000");
  });
});

// Guard, not a scenario of the change: it holds before and after.
describe("the email field is left alone", () => {
  it("sends exactly what was typed", async () => {
    const wire = serve(server);
    await openPhone(country("RU"));
    fireEvent.click(screen.getByRole("tab", { name: "Email" }));
    const field = await screen.findByPlaceholderText<HTMLInputElement>("you@example.com");
    expect(field.value).toBe("");
    typeText(field, "79000000000@example.com");
    const send = screen.getAllByRole("button", { name: "Send code" }).at(-1);
    if (send) fireEvent.click(send);
    await waitFor(() => expect(wire.requested).toEqual([{ email: "79000000000@example.com" }]));
  });
});
