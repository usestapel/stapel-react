/** Entering a one-time code in the default skin. */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { Form } from "antd";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { OtpField } from "../src/default/OtpField.js";
import { TotpManager } from "../src/default/security/TotpManager.js";
import { codeCells, openPhone, serve, submit, wrap } from "./entryHarness.js";
import type { Wire } from "./entryHarness.js";
import { BASE, capabilitiesDoc, testUser } from "./helpers.js";
import { backspace, composeEach, paste, typeText } from "./typing.js";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

async function atCode(
  length: number,
  verify?: () => Response
): Promise<{ cells: HTMLInputElement[]; wire: Wire }> {
  const wire = serve(server, { codeLength: length, ...(verify ? { verify } : {}) });
  const field = await openPhone();
  fireEvent.change(field, { target: { value: "+79000000000" } });
  submit();
  return { cells: await codeCells(length), wire };
}

const shown = (cells: readonly HTMLInputElement[]): string => cells.map((cell) => cell.value).join("");
const cell = (cells: readonly HTMLInputElement[], index: number): HTMLInputElement => {
  const found = cells[index];
  if (found === undefined) throw new Error(`no cell ${String(index)}`);
  return found;
};

describe("7. cell size", () => {
  it.each([4, 6, 8])("%i cells are fixed at 44x48 or more with a 20px digit or larger", async (length) => {
    const { cells } = await atCode(length);
    const fallback = (value: string): number => parseFloat(/, ([\d.]+px)\)$/.exec(value)?.[1] ?? "");
    for (const box of cells) {
      expect(fallback(box.style.width)).toBeGreaterThanOrEqual(44);
      expect(fallback(box.style.height)).toBeGreaterThanOrEqual(48);
      expect(fallback(box.style.fontSize)).toBeGreaterThanOrEqual(20);
    }
  });
});

describe("8. entering the code", () => {
  it("every cell is numeric, takes the SMS code, and the group is named", async () => {
    const { cells } = await atCode(6);
    for (const box of cells) {
      expect(box.inputMode).toBe("numeric");
      expect(box.getAttribute("autocomplete")).toBe("one-time-code");
    }
    expect(screen.getByRole("group", { name: "Enter the code we sent you" })).toBeDefined();
  });

  it.each([0, 2, 5])("a code pasted into cell %i fills every cell and is sent once", async (index) => {
    const { cells, wire } = await atCode(6);
    paste(cell(cells, index), "123 456");
    await waitFor(() => expect(wire.verified).toHaveLength(1));
    expect(wire.verified[0]).toMatchObject({ code: "123456" });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(wire.verified).toHaveLength(1);
  });

  it("part of a code pasted leaves the focus after it", async () => {
    const { cells } = await atCode(6);
    paste(cell(cells, 0), "123");
    expect(shown(cells)).toBe("123");
    expect(document.activeElement).toBe(cell(cells, 3));
  });

  it("the cells are one stop for Tab, say their place, and arrows move between them", async () => {
    const { cells } = await atCode(6);
    typeText(cell(cells, 0), "12");
    expect(cells.map((box) => box.tabIndex)).toEqual([-1, -1, 0, -1, -1, -1]);
    expect(cells.map((box) => box.getAttribute("aria-label"))).toContain("Digit 3 of 6");
    fireEvent.keyDown(cell(cells, 2), { key: "ArrowLeft" });
    expect(document.activeElement).toBe(cell(cells, 1));
    typeText(cell(cells, 1), "9");
    expect(shown(cells)).toBe("19");
  });

  it("Backspace on an empty cell clears the one before it", async () => {
    const { cells } = await atCode(6);
    typeText(cell(cells, 0), "12");
    backspace(cell(cells, 2));
    expect(shown(cells)).toBe("1");
  });

  /** In a form a full row stays. */
  async function inForm(typed: string): Promise<HTMLInputElement[]> {
    render(
      wrap(
        <Form>
          <Form.Item name="code">
            <OtpField aria-label="Code" length={6} />
          </Form.Item>
        </Form>
      )
    );
    const cells = await codeCells(6);
    typeText(cell(cells, 0), typed);
    return cells;
  }

  it.each([
    ["typed", typeText],
    ["composed", composeEach],
  ])("a code %s over another, some digits the same", async (_name, enter) => {
    const cells = await inForm("123456");
    act(() => cell(cells, 0).focus());
    enter(cell(cells, 0), "193456");
    expect(shown(cells)).toBe("193456");
    act(() => cell(cells, 0).focus());
    enter(cell(cells, 0), "12");
    expect(shown(cells)).toBe("123456");
    expect(document.activeElement).toBe(cell(cells, 2));
  });

  it("Backspace clears a filled cell with the caret before its digit; Tab stops at the focused cell", async () => {
    const cells = await inForm("123");
    act(() => cell(cells, 1).focus());
    expect(cells.map((box) => box.tabIndex)).toEqual([-1, 0, -1, -1, -1, -1]);
    cell(cells, 1).setSelectionRange(0, 0);
    backspace(cell(cells, 1));
    expect(cells.map((box) => box.value)).toEqual(["1", "", "3", "", "", ""]);
    expect(document.activeElement).toBe(cell(cells, 1));
  });

  it("SMS autofill into a later cell fills every cell", async () => {
    const { cells, wire } = await atCode(6);
    fireEvent.input(cell(cells, 3), { target: { value: "123456" } });
    await waitFor(() => expect(wire.verified).toHaveLength(1));
    expect(wire.verified[0]).toMatchObject({ code: "123456" });
  });

  it("typing advances, a letter does not, Backspace on an empty cell goes back", async () => {
    const { cells, wire } = await atCode(6);
    typeText(cell(cells, 0), "1a2");
    expect(shown(cells)).toBe("12");
    expect(document.activeElement).toBe(cell(cells, 2));
    backspace(cell(cells, 2));
    expect(document.activeElement).toBe(cell(cells, 1));
    expect(wire.verified).toEqual([]);
  });

  it("a wrong code says so, clears, stays editable, takes focus back and accepts the next one", async () => {
    const { cells, wire } = await atCode(6);
    paste(cell(cells, 4), "111111");
    await screen.findByText(/Wrong code|code/i, { selector: ".ant-alert *" });
    await waitFor(() => expect(shown(cells)).toBe(""));
    expect(cells.every((box) => !box.disabled && !box.readOnly)).toBe(true);
    expect(document.activeElement).toBe(cell(cells, 0));
    paste(cell(cells, 4), "222222");
    await waitFor(() => expect(wire.verified).toHaveLength(2));
    expect(wire.verified[1]).toMatchObject({ code: "222222" });
  });
});

describe("9. authenticator codes", () => {
  it("the sign-in step-up is numeric and one-time-code; a backup code is neither", async () => {
    await atCode(6, () =>
      HttpResponse.json({ status: "TOTP_REQUIRED", challenge_token: "c", expires_in: 300 })
    ).then(({ cells }) => paste(cell(cells, 0), "123456"));
    const field = await screen.findByLabelText<HTMLInputElement>("Enter your 6-digit code");
    expect(field.inputMode).toBe("numeric");
    expect(field.getAttribute("autocomplete")).toBe("one-time-code");
    fireEvent.click(screen.getByRole("button", { name: "Use a backup code" }));
    const backup = await screen.findByLabelText<HTMLInputElement>("Use a backup code");
    expect(backup.inputMode).not.toBe("numeric");
    expect(backup.getAttribute("autocomplete")).toBe("off");
  });

  it("the settings page's disable and enrol codes", async () => {
    let enabled = true;
    server.use(
      http.get(`${BASE}/capabilities/`, () =>
        HttpResponse.json(capabilitiesDoc({ passkey: false, sso: false }) as object)
      ),
      http.get(`${BASE}/me/`, () => HttpResponse.json(testUser())),
      http.get(`${BASE}/security/status/`, () =>
        HttpResponse.json({
          totp: { is_enabled: enabled, backup_codes_remaining: 3 },
          sessions: { active_count: 1 },
          passkeys: { count: 0 },
        })
      ),
      http.get(`${BASE}/totp/change/delayed/status/`, () => HttpResponse.json({ has_pending_change: false })),
      http.post(`${BASE}/totp/setup/`, () =>
        HttpResponse.json({ secret: "JBSWY3DPEHPK3PXP", qr_uri: "otpauth://totp/demo", expires_in: 300 })
      )
    );
    const { unmount } = render(wrap(<TotpManager />));
    fireEvent.click(await screen.findByRole("button", { name: "Disable" }));
    const field = await waitFor(() => {
      const found = document.querySelector<HTMLInputElement>("form input");
      if (found === null) throw new Error("no field yet");
      return found;
    });
    expect(field.inputMode).toBe("numeric");
    expect(field.getAttribute("autocomplete")).toBe("one-time-code");
    unmount();

    enabled = false;
    render(wrap(<TotpManager />));
    fireEvent.click(await screen.findByRole("button", { name: "Set up" }));
    const cells = await codeCells(6);
    expect(cells.every((box) => box.inputMode === "numeric")).toBe(true);
    expect(cells.every((box) => box.getAttribute("autocomplete") === "one-time-code")).toBe(true);
  });
});
