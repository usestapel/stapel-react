/** What a host restyles the code cells by: MODULE.md, "Restyling the code cells". */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { ConfigProvider, Form } from "antd";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { OtpField } from "../src/default/OtpField.js";
import type { OtpFieldProps } from "../src/default/OtpField.js";
import { TotpManager } from "../src/default/security/TotpManager.js";
import { cellNow, cellsNow, codeCells } from "./codeCells.js";
import { openPhone, serve, submit, wrap } from "./entryHarness.js";
import type { RuntimeExtras } from "./entryHarness.js";
import { BASE, capabilitiesDoc, testUser } from "./helpers.js";
import { typeText } from "./typing.js";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const ANTD: RuntimeExtras = { codeCells: "antd" };

function field(props: Partial<OtpFieldProps> = {}, extras: RuntimeExtras = {}, around = (it: ReactNode) => it): void {
  render(wrap(around(<OtpField aria-label="Code" length={6} {...props} />), extras));
}
const row = (): HTMLElement => screen.getByRole("group", { name: "Code" });

/** Every custom property a cell or its row reads, with its default. */
function properties(): Record<string, string> {
  const styles = [row(), cellNow(0)].map((element) => element.getAttribute("style") ?? "").join(";");
  const found = [...styles.matchAll(/var\((--[\w-]+), ([\w.-]+)\)/g)];
  return Object.fromEntries(found.map(([, name, fallback]) => [name, fallback]));
}

const DEFAULTS = {
  "--stapel-auth-code-cell-width": "44px",
  "--stapel-auth-code-cell-height": "48px",
  "--stapel-auth-code-cell-gap": "8px",
  "--stapel-auth-code-cell-font-size": "22px",
  "--stapel-auth-code-cell-font-weight": "revert-layer",
  "--stapel-auth-code-cell-color": "revert-layer",
  "--stapel-auth-code-cell-background": "revert-layer",
  "--stapel-auth-code-cell-border-width": "revert-layer",
  "--stapel-auth-code-cell-border-color": "revert-layer",
  "--stapel-auth-code-cell-radius": "revert-layer",
  "--stapel-auth-code-cell-shadow": "revert-layer",
};

describe("the skin's own cells", () => {
  it("read these custom properties and no others", () => {
    field();
    expect(properties()).toEqual(DEFAULTS);
  });

  it("carry these class names and states", () => {
    field({ value: "12", length: 4, status: "error" });
    expect(row().classList.contains("stapel-auth-code-row")).toBe(true);
    for (const cell of cellsNow()) expect(cell.classList.contains("stapel-auth-code-cell")).toBe(true);
    expect(cellsNow().map((cell) => cell.hasAttribute("data-filled"))).toEqual([true, true, false, false]);
    expect(cellsNow().every((cell) => cell.hasAttribute("data-invalid"))).toBe(true);
  });

  it("are not marked invalid without an error", () => {
    field();
    expect(cellsNow().some((cell) => cell.hasAttribute("data-invalid"))).toBe(false);
  });

  it.each([
    ["taller controls and larger text", { controlHeight: 56, fontSizeLG: 24 }, "56px", "24px"],
    ["smaller controls and text", { controlHeight: 24, fontSizeLG: 12 }, "48px", "22px"],
  ])("follow a theme with %s, never below a touch target", (_name, token, height, size) => {
    field({}, {}, (it) => <ConfigProvider theme={{ token }}>{it}</ConfigProvider>);
    expect(properties()).toMatchObject({
      "--stapel-auth-code-cell-height": height,
      "--stapel-auth-code-cell-font-size": size,
    });
  });

  it("are documented by every name", () => {
    const doc = readFileSync(join(import.meta.dirname, "../MODULE.md"), "utf8");
    const names = [...Object.keys(DEFAULTS), "stapel-auth-code-row", "stapel-auth-code-cell", "data-filled", "data-invalid"];
    for (const name of names) expect(doc).toContain(`\`${name.replace("--stapel-auth-code-cell-", "…-")}\``);
  });
});

describe('codeCells: "antd"', () => {
  it("draws antd's own field in the row width the sign-in gives it", () => {
    field({}, ANTD);
    expect(row().classList.contains("ant-otp")).toBe(true);
    expect(row().style.width).toBe("100%");
    expect(document.querySelector(".stapel-auth-code-cell")).toBeNull();
    expect(cellsNow()).toHaveLength(6);
  });

  it("sends the code from the sign-in screen, digits only, and clears a refused one", async () => {
    const wire = serve(server, { codeLength: 4 });
    const phone = await openPhone(ANTD);
    fireEvent.change(phone, { target: { value: "+79000000000" } });
    submit();
    const cells = await codeCells(4);
    expect(document.querySelector(".ant-otp")).not.toBeNull();
    expect(cells.every((cell) => cell.inputMode === "numeric")).toBe(true);
    typeText(cellNow(0), "1a٢34");
    await waitFor(() => expect(wire.verified).toHaveLength(1));
    expect(wire.verified[0]).toMatchObject({ code: "1234" });
    await waitFor(() => expect(cellsNow().map((cell) => cell.value).join("")).toBe(""));
    expect(document.activeElement).toBe(cellNow(0));
  });

  it("gives the code to a form", async () => {
    const sent: unknown[] = [];
    field({}, ANTD, (it) => (
      <Form onFinish={(values) => sent.push(values)}>
        <Form.Item name="code">{it}</Form.Item>
        <button type="submit">Go</button>
      </Form>
    ));
    typeText(cellNow(0), "123456");
    fireEvent.click(screen.getByRole("button", { name: "Go" }));
    await waitFor(() => expect(sent).toEqual([{ code: "123456" }]));
  });

  it("leaves the authenticator set-up field at antd's own size", async () => {
    server.use(
      http.get(`${BASE}/capabilities/`, () => HttpResponse.json(capabilitiesDoc({ passkey: false, sso: false }) as object)),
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
    render(wrap(<TotpManager />, ANTD));
    fireEvent.click(await screen.findByRole("button", { name: "Set up" }));
    await codeCells(6);
    const otp = document.querySelector<HTMLElement>(".ant-otp");
    expect(otp?.style.width).toBe("");
    expect(cellNow(0).style.aspectRatio).toBe("");
  });
});
