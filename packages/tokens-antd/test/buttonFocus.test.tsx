// @vitest-environment jsdom
/**
 * The Button focus pair: antd has no token for a button's outline alone, so
 * the config carries the colour in a variable and one rule reads it.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { Button, ConfigProvider, Tour } from "antd";
import { colors } from "@stapel/tokens";
import * as bridge from "../src/index.js";
import { toAntdThemeConfig, toAntdThemeWithButtonFocus } from "../src/index.js";
import { BUTTON_FOCUS_STYLE_HREF, PHONE_TOUCH_FLOOR_STYLE_HREF, SkinTheme } from "../src/skin.js";
import { installMatchMedia, resetViewportListeners, setViewport } from "./env.js";

const sheet = (prefix: string): HTMLStyleElement | null =>
  document.querySelector(`style[data-href~="${BUTTON_FOCUS_STYLE_HREF}-${prefix}"]`);
const allCss = (): string => [...document.querySelectorAll("style")].map((s) => s.textContent).join("\n");
const ring = `--ant-stapel-focus-ring:${colors["focus-ring"].light}`;

beforeEach(() => {
  installMatchMedia();
  setViewport(1280);
});

afterEach(() => {
  cleanup();
  resetViewportListeners();
  document.head.querySelectorAll("style").forEach((s) => s.remove());
});

describe("toAntdThemeWithButtonFocus", () => {
  it("colours the outline from its own variable, and leaves antd's where the config is not applied", () => {
    expect(toAntdThemeWithButtonFocus("light").css).toBe(
      ".ant-btn.ant-btn:not(:disabled):focus-visible{" +
        "outline-color:var(--ant-stapel-focus-ring,var(--ant-color-primary-border))}" +
        ".ant-tour-primary .ant-btn.ant-btn:not(:disabled):focus-visible," +
        ".ant-tour-primary .ant-tour-section .ant-tour-close.ant-tour-close:focus-visible{" +
        "outline-color:var(--ant-stapel-tour-focus-ring,var(--ant-color-primary-border))}"
    );
  });

  it("follows antd's class prefix", () => {
    const { css } = toAntdThemeWithButtonFocus("light", "host");
    expect(css).toContain(".host-btn.host-btn:not(:disabled):focus-visible{");
    expect(css).toContain("var(--host-stapel-focus-ring,var(--host-color-primary-border))");
  });

  it("follows antd's variable prefix when it is not the class prefix", () => {
    const { css } = toAntdThemeWithButtonFocus("light", "host", "vars");
    expect(css).toContain(".host-btn.host-btn:not(:disabled):focus-visible{");
    expect(css).toContain("var(--vars-stapel-focus-ring,var(--vars-color-primary-border))");
  });

  it("is the only way to the override of the Button border token", () => {
    expect(Object.keys(bridge).filter((name) => /button/i.test(name))).toEqual(["toAntdThemeWithButtonFocus"]);
    const plain = toAntdThemeConfig("light").components?.Button;
    const paired = toAntdThemeWithButtonFocus("light").config.components?.Button;
    expect(plain).toMatchObject({ stapelFocusRing: colors["focus-ring"].light });
    expect(paired).toEqual({ ...plain, colorPrimaryBorder: colors["brand-subtle"].light });
    expect(plain?.colorPrimaryBorder).not.toBe(paired?.colorPrimaryBorder);
  });

  it("makes antd emit the variable on a button, as the default config does; stock antd does not", () => {
    render(
      <ConfigProvider>
        <Button type="primary">Save</Button>
      </ConfigProvider>
    );
    expect(allCss()).toContain(".ant-btn{");
    expect(allCss()).not.toContain("stapel-focus-ring");
    for (const theme of [toAntdThemeConfig("light"), toAntdThemeWithButtonFocus("light").config]) {
      cleanup();
      document.head.querySelectorAll("style").forEach((s) => s.remove());
      render(
        <ConfigProvider theme={theme}>
          <Button type="primary">Save</Button>
        </ConfigProvider>
      );
      expect(allCss()).toContain(ring);
    }
    // Without the rule nothing reads it.
    expect(allCss()).not.toContain("var(--ant-stapel-focus-ring");
  });
});

describe("a primary Tour", () => {
  it("gets its outline colour on the tour and its next fill on the button", () => {
    render(
      <ConfigProvider theme={toAntdThemeWithButtonFocus("dark").config}>
        <Tour open type="primary" steps={[{ title: "One" }, { title: "Two" }]} />
      </ConfigProvider>
    );
    const rules = (name: string): string[] => allCss().match(new RegExp(`[^{}]*\\{[^{}]*${name}:[^{}]*`, "g")) ?? [];
    const label = colors["text-on-accent"].dark;
    expect(rules("--ant-stapel-tour-focus-ring").join("\n")).toMatch(new RegExp(`ant-tour[^{]*\\{.*${label}`));
    expect(rules("--ant-color-white").some((r) => /ant-btn/.test(r) && r.includes(`--ant-color-white:${label}`))).toBe(true);
  });
});

describe("SkinTheme", () => {
  it.each(["ant", "host"])("applies both halves under the prefix %s", (prefix) => {
    render(
      <ConfigProvider prefixCls={prefix}>
        <SkinTheme>
          <Button type="primary">Save</Button>
        </SkinTheme>
      </ConfigProvider>
    );
    expect(sheet(prefix)?.textContent).toBe(toAntdThemeWithButtonFocus("light", prefix).css);
    expect(allCss()).toContain(ring.replace("--ant-", `--${prefix}-`));
  });

  it("reads the variable prefix of the enclosing theme", () => {
    render(
      <ConfigProvider prefixCls="host" theme={{ cssVar: { prefix: "vars" } }}>
        <SkinTheme>
          <Button type="primary">Save</Button>
        </SkinTheme>
      </ConfigProvider>
    );
    expect(sheet("host-vars")?.textContent).toBe(toAntdThemeWithButtonFocus("light", "host", "vars").css);
    expect(allCss()).toContain(ring.replace("--ant-", "--vars-"));
  });

  it("passes the host's CSP nonce to its stylesheets", () => {
    setViewport(390);
    render(
      <ConfigProvider prefixCls="csp" csp={{ nonce: "n0" }}>
        <SkinTheme>
          <Button type="primary">Save</Button>
        </SkinTheme>
      </ConfigProvider>
    );
    expect(sheet("csp")?.nonce).toBe("n0");
    const phone = document.querySelector<HTMLStyleElement>(`style[data-href~="${PHONE_TOUCH_FLOOR_STYLE_HREF}"]`);
    expect(phone?.nonce).toBe("n0");
  });
});
