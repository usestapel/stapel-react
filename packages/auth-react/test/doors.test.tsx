/**
 * Capability-gated panels (`src/model/doors.ts`).
 *
 * stapel-auth 0.55 does not mount a closed door, so a panel that reads a
 * door's route on a deployment with that door off gets a 404. The panel must
 * not be mounted there (its request is never sent), and must stay mounted
 * whenever the capabilities read cannot say "off": failed, or key absent.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement, ReactNode } from "react";
import { I18nProvider, createI18n } from "@stapel/core";
import { createAuthRuntime } from "../src/model/runtime.js";
import { AuthProvider } from "../src/headless/AuthProvider.js";
import { registerAuthI18n } from "../src/i18n/keys.js";
import { authDoorVerdict } from "../src/model/doors.js";
import type { Capabilities } from "../src/api/types.js";
import { PasskeysManager } from "../src/default/security/PasskeysManager.js";
import { SsoOrgsPanel } from "../src/default/admin/index.js";
import { BASE, capabilitiesDoc } from "./helpers.js";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());

function wrap(children: ReactNode): ReactElement {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const i18n = createI18n({ locale: "en" });
  registerAuthI18n(i18n);
  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider i18n={i18n}>
        <AuthProvider runtime={createAuthRuntime({ baseUrl: BASE })}>{children}</AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}

type CapsAnswer = "on" | "off" | "absent" | "failed";

/** Serve capabilities as asked and count reads of the door's own route. */
function serve(
  answer: CapsAnswer,
  door: { route: string; body: unknown }
): { reads: () => number } {
  let reads = 0;
  server.use(
    http.get(`${BASE}/capabilities/`, () => {
      if (answer === "failed") {
        return HttpResponse.json({ localizable_error: "error.500.internal" }, { status: 500 });
      }
      if (answer === "absent") return HttpResponse.json({ methods: [] });
      const on = answer === "on";
      return HttpResponse.json(capabilitiesDoc({ passkey: on, sso: on }));
    }),
    http.get(`${BASE}/${door.route}`, () => {
      reads += 1;
      return HttpResponse.json(door.body);
    })
  );
  return { reads: () => reads };
}

/** Let every pending request settle before asserting something did NOT happen. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 100));
}

describe("authDoorVerdict", () => {
  const caps = (doc: unknown): Partial<Capabilities> => doc as Partial<Capabilities>;

  it("reads passkey from login.passkey", () => {
    expect(authDoorVerdict(caps(capabilitiesDoc({ passkey: true, sso: false })), "passkey")).toBe(true);
    expect(authDoorVerdict(caps(capabilitiesDoc({ passkey: false, sso: true })), "passkey")).toBe(false);
  });

  it("opens sso when either the login or the registration axis is on", () => {
    expect(authDoorVerdict(caps({ login: { sso: false }, registration: { sso: true } }), "sso")).toBe(true);
    expect(authDoorVerdict(caps({ login: { sso: true }, registration: { sso: false } }), "sso")).toBe(true);
    expect(authDoorVerdict(caps({ login: { sso: false }, registration: { sso: false } }), "sso")).toBe(false);
  });

  it("says nothing when the document does not carry the key", () => {
    expect(authDoorVerdict(undefined, "passkey")).toBeUndefined();
    expect(authDoorVerdict(caps({ methods: [] }), "passkey")).toBeUndefined();
    // One axis off and the other unreported is not "off".
    expect(authDoorVerdict(caps({ login: { sso: false } }), "sso")).toBeUndefined();
  });
});

describe("<PasskeysManager/> behind the passkey door", () => {
  const door = { route: "passkey/", body: { passkeys: [] } };

  it("is not mounted, and never reads passkey/, when capabilities say off", async () => {
    const served = serve("off", door);
    render(wrap(<PasskeysManager />));
    await settle();
    expect(screen.queryByTestId("passkeys-manager")).toBeNull();
    expect(served.reads()).toBe(0);
  });

  it.each<CapsAnswer>(["on", "absent", "failed"])(
    "renders and reads passkey/ when capabilities are %s",
    async (answer) => {
      const served = serve(answer, door);
      render(wrap(<PasskeysManager />));
      await waitFor(() => expect(screen.getByTestId("passkeys-manager")).toBeDefined());
      await waitFor(() => expect(served.reads()).toBe(1));
    }
  );
});

describe("<SsoOrgsPanel/> behind the sso door", () => {
  const door = { route: "sso/orgs/", body: [] };

  it("states that SSO is off, and never reads sso/orgs/, when capabilities say off", async () => {
    const served = serve("off", door);
    render(wrap(<SsoOrgsPanel />));
    await waitFor(() => expect(screen.getByTestId("sso-door-closed")).toBeDefined());
    expect(screen.getByText("SSO is off on this server")).toBeDefined();
    expect(screen.queryByTestId("sso-orgs-add")).toBeNull();
    await settle();
    expect(served.reads()).toBe(0);
  });

  it.each<CapsAnswer>(["on", "absent", "failed"])(
    "renders the organizations screen when capabilities are %s",
    async (answer) => {
      const served = serve(answer, door);
      render(wrap(<SsoOrgsPanel />));
      await waitFor(() => expect(screen.getByTestId("sso-orgs-add")).toBeDefined());
      expect(screen.queryByTestId("sso-door-closed")).toBeNull();
      await waitFor(() => expect(served.reads()).toBe(1));
    }
  );
});
