/**
 * The rationale surface, end to end through the real controller: the prompt
 * shows BEFORE the browser is asked, the main button asks inside the click,
 * a refusal continues to the soft step with the settings help, the
 * destructive step offers "don't show again", and the surface is a sheet on
 * a phone and a modal otherwise.
 */
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { createI18n, I18nProvider } from "@stapel/core";
import type { ReactElement } from "react";
import {
  createPermissions,
  defineScenario,
  memoryPromptStore,
  PermissionsProvider,
  PermissionStatuses,
  usePromptHostAttached,
} from "../src/index.js";
import type { PermissionPlatform, PermissionStatus } from "../src/index.js";
import { PermissionPromptDialog, PermissionsHost, PERMISSION_PROMPT_TESTIDS } from "../src/default/index.js";
import { permissionsI18nBundleRu } from "../src/i18n/ru.js";

const HOUR = 60 * 60 * 1000;

function setup(initial: PermissionStatus, answer: PermissionStatus) {
  let status = initial;
  const request = vi.fn(() => {
    status = answer;
    return Promise.resolve({ status: answer, prompted: true });
  });
  const platform: PermissionPlatform = {
    status: () => Promise.resolve(status),
    request,
    openSettings: () => Promise.resolve(false),
  };
  let time = 1_800_000_000_000;
  const permissions = createPermissions({ platform, store: memoryPromptStore(), clock: () => time });
  render(
    <PermissionsProvider permissions={permissions}>
      <PermissionsHost surface="sheet" />
    </PermissionsProvider>
  );
  return {
    permissions,
    request,
    advance: (ms: number) => {
      time += ms;
    },
  };
}

const notify = defineScenario({ id: "notify.reply", kind: "notifications", purpose: "opportunistic" });

/** Starts `run` and lets the prompt reach the screen; resolves with the still-pending outcome. */
async function start(run: () => Promise<unknown>): Promise<{ readonly outcome: Promise<unknown> }> {
  let outcome!: Promise<unknown>;
  await act(async () => {
    outcome = run();
    await new Promise((r) => setTimeout(r, 0));
  });
  return { outcome };
}

describe("rationale → browser prompt", () => {
  it("shows our sheet first; the browser is asked only by the main button", async () => {
    const { permissions, request } = setup(PermissionStatuses.canAsk, PermissionStatuses.granted());
    const { outcome } = await start(() => permissions.nudge(notify));
    expect(await screen.findByTestId(PERMISSION_PROMPT_TESTIDS.prompt)).toBeTruthy();
    expect(screen.getByText("Turn on notifications?")).toBeTruthy();
    expect(request).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId(PERMISSION_PROMPT_TESTIDS.primary));
    // Inside the click, before any await: the browser's gesture requirement.
    expect(request).toHaveBeenCalledTimes(1);
    await act(async () => {
      expect(await outcome).toEqual({ type: "granted", status: PermissionStatuses.granted() });
    });
  });

  it("'Not now' closes without asking the browser", async () => {
    const { permissions, request } = setup(PermissionStatuses.canAsk, PermissionStatuses.granted());
    let outcome: unknown;
    await act(async () => {
      void permissions.nudge(notify).then((o) => {
        outcome = o;
      });
      await new Promise((r) => setTimeout(r, 0));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId(PERMISSION_PROMPT_TESTIDS.secondary));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(request).not.toHaveBeenCalled();
    expect(outcome).toEqual({ type: "dismissed", step: "ask", never: false });
    expect(screen.queryByTestId(PERMISSION_PROMPT_TESTIDS.prompt)).toBeNull();
  });

  it("a browser refusal continues to the soft step, which says how to turn it back on", async () => {
    const { permissions } = setup(PermissionStatuses.canAsk, PermissionStatuses.denied);
    await act(async () => {
      void permissions.nudge(notify);
      await new Promise((r) => setTimeout(r, 0));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId(PERMISSION_PROMPT_TESTIDS.primary));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(screen.getByText("Notifications are blocked")).toBeTruthy();
    expect(screen.getByText(/site settings/)).toBeTruthy();
    expect(screen.getByTestId(PERMISSION_PROMPT_TESTIDS.primary).textContent).toBe("Check again");
    expect(screen.getByTestId(PERMISSION_PROMPT_TESTIDS.secondary).textContent).toBe("Not now");
  });

  it("a day later the refusal evolves to 'Don't show again', and that sticks", async () => {
    const { permissions, advance } = setup(PermissionStatuses.denied, PermissionStatuses.denied);
    await act(async () => {
      void permissions.nudge(notify);
      await new Promise((r) => setTimeout(r, 0));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId(PERMISSION_PROMPT_TESTIDS.secondary));
      await new Promise((r) => setTimeout(r, 0));
    });
    advance(24 * HOUR);
    let outcome: unknown;
    await act(async () => {
      void permissions.nudge(notify).then((o) => {
        outcome = o;
      });
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(screen.getByTestId(PERMISSION_PROMPT_TESTIDS.secondary).textContent).toBe("Don't show again");
    await act(async () => {
      fireEvent.click(screen.getByTestId(PERMISSION_PROMPT_TESTIDS.secondary));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(outcome).toEqual({ type: "dismissed", step: "denied_destructive", never: true });
    advance(100 * HOUR);
    expect(await permissions.nudge(notify)).toEqual({ type: "suppressed", reason: { type: "never" } });
  });
});

describe("the surface", () => {
  it("is a sheet on a phone (stacked, main first) and a modal on desktop (row, main last)", () => {
    const scenario = defineScenario({ id: "voice", kind: "microphone", purpose: "essential" });
    const { unmount } = render(<PermissionPromptDialog scenario={scenario} step="ask" onChoice={() => {}} surface="sheet" />);
    expect(document.querySelector("[data-stapel-dialog-surface='sheet']")).not.toBeNull();
    let buttons = [...document.querySelectorAll("[data-testid^='stapel-permissions-']")]
      .map((b) => b.getAttribute("data-testid"))
      .filter((id) => id === PERMISSION_PROMPT_TESTIDS.primary || id === PERMISSION_PROMPT_TESTIDS.secondary);
    expect(buttons).toEqual([PERMISSION_PROMPT_TESTIDS.primary, PERMISSION_PROMPT_TESTIDS.secondary]);
    unmount();
    render(<PermissionPromptDialog scenario={scenario} step="ask" onChoice={() => {}} surface="modal" />);
    expect(document.querySelector("[data-stapel-dialog-surface='modal']")).not.toBeNull();
    buttons = [...document.querySelectorAll("[data-testid^='stapel-permissions-']")]
      .map((b) => b.getAttribute("data-testid"))
      .filter((id) => id === PERMISSION_PROMPT_TESTIDS.primary || id === PERMISSION_PROMPT_TESTIDS.secondary);
    expect(buttons).toEqual([PERMISSION_PROMPT_TESTIDS.secondary, PERMISSION_PROMPT_TESTIDS.primary]);
  });

  it("each entry point brings its own copy and icon; the rest falls back to the kind, then generic", () => {
    const engine = createI18n({
      locale: "en",
      bundles: {
        en: {
          "stapel.permissions.chat.voice.ask.title": "Record a voice message?",
          "stapel.permissions.chat.voice.ask.rationale": "Hold the button to talk.",
        },
      },
    });
    const scenario = defineScenario({
      id: "chat.voice",
      kind: "microphone",
      purpose: "essential",
      texts: "chat.voice",
      icon: "acme.voice",
    });
    render(
      <I18nProvider i18n={engine}>
        <PermissionPromptDialog
          scenario={scenario}
          step="ask"
          onChoice={() => {}}
          surface="modal"
          icons={{ "acme.voice": <span data-testid="own-icon" /> }}
        />
      </I18nProvider>
    );
    expect(screen.getByText("Record a voice message?")).toBeTruthy();
    expect(screen.getByText("Hold the button to talk.")).toBeTruthy();
    expect(screen.getByTestId(PERMISSION_PROMPT_TESTIDS.primary).textContent).toBe("Continue");
    expect(screen.getByTestId("own-icon")).toBeTruthy();
  });

  it("renders in Russian when the host registers the ru bundle", () => {
    const engine = createI18n({ locale: "ru", bundles: { ru: permissionsI18nBundleRu } });
    const scenario = defineScenario({ id: "geo", kind: "location.when_in_use", purpose: "essential" });
    render(
      <I18nProvider i18n={engine}>
        <PermissionPromptDialog scenario={scenario} step="denied_destructive" onChoice={() => {}} surface="sheet" />
      </I18nProvider>
    );
    expect(screen.getByText("Геолокация заблокирована")).toBeTruthy();
    expect(screen.getByTestId(PERMISSION_PROMPT_TESTIDS.secondary).textContent).toBe("Больше не показывать");
  });
});

describe("usePromptHostAttached", () => {
  function Probe(): ReactElement {
    return <span data-testid="attached">{String(usePromptHostAttached())}</span>;
  }

  it("is false with no host and turns true when a PermissionsHost mounts, false again when it goes", () => {
    const platform: PermissionPlatform = {
      status: () => Promise.resolve(PermissionStatuses.canAsk),
      request: () => Promise.resolve({ status: PermissionStatuses.granted(), prompted: true }),
      openSettings: () => Promise.resolve(false),
    };
    const permissions = createPermissions({ platform, store: memoryPromptStore() });
    const view = render(
      <PermissionsProvider permissions={permissions}>
        <Probe />
      </PermissionsProvider>
    );
    expect(screen.getByTestId("attached").textContent).toBe("false");
    expect(permissions.hasPromptHost()).toBe(false);
    view.rerender(
      <PermissionsProvider permissions={permissions}>
        <Probe />
        <PermissionsHost surface="sheet" />
      </PermissionsProvider>
    );
    expect(screen.getByTestId("attached").textContent).toBe("true");
    expect(permissions.hasPromptHost()).toBe(true);
    view.rerender(
      <PermissionsProvider permissions={permissions}>
        <Probe />
      </PermissionsProvider>
    );
    expect(screen.getByTestId("attached").textContent).toBe("false");
  });
});
