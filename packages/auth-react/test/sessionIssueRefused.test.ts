/**
 * Any step that would issue a session may be answered with
 * `error.401.invalid_credentials`. It is a failed sign-in like any other: the
 * flow lands in its error state and no session appears.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import {
  authI18nBundleEn,
  createAnonymousFlow,
  createAuthRuntime,
  createAuthenticatorChangeFlow,
  createForcedPasswordChangeFlow,
  createMfaEnrollFlow,
  createOAuthFlow,
  createOtpFlow,
  createPasskeyLoginFlow,
  createPasswordChangeFlow,
  createPasswordLoginFlow,
  createPasswordRegisterFlow,
  createPasswordResetFlow,
  createQrLoginFlow,
} from "../src/index.js";
import type { AuthResponse, AuthRuntime } from "../src/index.js";
import { registerAuthI18nEs } from "../src/i18n/es.js";
import { registerAuthI18nRu } from "../src/i18n/ru.js";
import { createI18n } from "@stapel/core";
import { BASE } from "./helpers.js";

const CODE = "error.401.invalid_credentials";
/** What a sign-in without a password says instead. */
const FAILED = "auth.sign_in.failed";
const WITHOUT_PASSWORD = ["the emailed code", "the TOTP step of a code sign-in", "the passkey"];
const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const refused = (): Response =>
  HttpResponse.json({ error: "Invalid credentials", localizable_error: CODE, params: {} }, { status: 401 });
const challenge = (): Response =>
  HttpResponse.json({ status: "TOTP_REQUIRED", challenge_token: "ch", expires_in: 300 });
const sent = (): Response => HttpResponse.json({ message: "sent", target: "a***" });

/** The call that was refused last. */
let refusedAt = "";

/** Everything is refused except what a case answers itself. */
beforeEach(() => {
  server.use(
    http.post(`${BASE}/token/refresh/`, refused),
    http.post(`${BASE}/*`, ({ request }) => {
      refusedAt = request.url.slice(BASE.length);
      return refused();
    }),
    http.get(`${BASE}/me/`, refused)
  );
});

type Flow = { readonly machine: { getState(): unknown } };
type Deps = {
  readonly api: AuthRuntime["api"];
  readonly onAuthenticated: (result: AuthResponse) => void;
};

const CASES: readonly [string, string, (deps: Deps) => Promise<Flow>][] = [
  ["the emailed code", "/email/verify/", async (deps) => {
    server.use(http.post(`${BASE}/email/request/`, sent));
    const flow = createOtpFlow(deps);
    await flow.requestCode("email", "ada@app.example");
    await flow.submitCode("123456");
    return flow;
  }],
  ["the TOTP step of a code sign-in", "/totp/challenge/verify/", async (deps) => {
    server.use(
      http.post(`${BASE}/phone/request/`, sent),
      http.post(`${BASE}/phone/verify/`, challenge)
    );
    const flow = createOtpFlow(deps);
    await flow.requestCode("phone", "+442079460958");
    await flow.submitCode("123456");
    await flow.submitTotp({ code: "123456" });
    return flow;
  }],
  ["the password", "/password/login/", async (deps) => {
    const flow = createPasswordLoginFlow(deps);
    await flow.login("ada", "secret");
    return flow;
  }],
  ["the TOTP step of a password sign-in", "/totp/challenge/verify/", async (deps) => {
    server.use(http.post(`${BASE}/password/login/`, challenge));
    const flow = createPasswordLoginFlow(deps);
    await flow.login("ada", "secret");
    await flow.submitTotp({ code: "123456" });
    return flow;
  }],
  ["the OAuth exchange", "/oauth/login/", async (deps) => {
    const flow = createOAuthFlow(deps);
    await flow.exchange("google", "token");
    return flow;
  }],
  ["the TOTP step of an OAuth sign-in", "/totp/challenge/verify/", async (deps) => {
    server.use(http.post(`${BASE}/oauth/login/`, challenge));
    const flow = createOAuthFlow(deps);
    await flow.exchange("google", "token");
    await flow.submitTotp({ code: "123456" });
    return flow;
  }],
  ["the passkey", "/passkey/authenticate/complete/", async (deps) => {
    server.use(
      http.post(`${BASE}/passkey/authenticate/begin/`, () =>
        HttpResponse.json({ options: {}, challenge_token: "ch" })
      )
    );
    const flow = createPasskeyLoginFlow({ ...deps, webauthnGet: () => Promise.resolve({ id: "c" }) });
    await flow.begin();
    return flow;
  }],
  ["the registration with a password", "/password/register/", async (deps) => {
    const flow = createPasswordRegisterFlow(deps);
    await flow.register({ email: "ada@app.example", password: "secret" } as never);
    return flow;
  }],
  ["the password reset", "/password/reset/email/verify/", async (deps) => {
    server.use(http.post(`${BASE}/password/reset/email/request/`, sent));
    const flow = createPasswordResetFlow(deps);
    await flow.request("email", "ada@app.example");
    await flow.submit("123456", "new-secret");
    return flow;
  }],
  ["the first password change", "/password/forced-change/", async (deps) => {
    const flow = createForcedPasswordChangeFlow({ ...deps, challengeToken: "ch" });
    await flow.submit("new-secret");
    return flow;
  }],
  ["the password change by code", "/password/change/otp/verify/", async (deps) => {
    server.use(http.post(`${BASE}/password/change/otp/request/`, sent));
    const flow = createPasswordChangeFlow(deps);
    await flow.requestOtp("email");
    await flow.submitOtp("123456", "new-secret");
    return flow;
  }],
  ["the MFA enrolment exchange", "/mfa/enroll/exchange/", async ({ api }) => {
    const flow = createMfaEnrollFlow({ api, challengeToken: "ch" });
    await flow.exchange();
    return flow;
  }],
  ["the guest account", "/anonymous/", async (deps) => {
    const flow = createAnonymousFlow(deps);
    await flow.create();
    return flow;
  }],
  ["the contact change", "/email/change/instant/verify-new/", async (deps) => {
    server.use(
      http.post(`${BASE}/email/change/instant/request-old/`, sent),
      http.post(`${BASE}/email/change/instant/verify-old/`, () =>
        HttpResponse.json({ status: "OLD_VERIFIED", change_token: "t", expires_at: "2026-01-01T00:00:00Z" })
      ),
      http.post(`${BASE}/email/change/instant/request-new/`, sent)
    );
    const flow = createAuthenticatorChangeFlow(deps);
    await flow.startInstant("email");
    await flow.submitOldCode("123456");
    await flow.requestNew("new@app.example");
    await flow.submitNewCode("123456");
    return flow;
  }],
];

describe("a session refused with invalid credentials", () => {
  it.each(CASES)("by %s", async (name, path, run) => {
    const { api, session } = createAuthRuntime({ baseUrl: BASE, bootstrapProbe: "off" });
    const flow = await run({ api, onAuthenticated: session.adopt });
    expect(refusedAt).toBe(path);
    expect(flow.machine.getState()).toMatchObject({ 
      error: { code: WITHOUT_PASSWORD.includes(name) ? FAILED : CODE, status: 401 },
    });
    expect(session.getState().status).toBe("anonymous");
  });

  it("by the login grant: the call rejects with it", async () => {
    const { api } = createAuthRuntime({ baseUrl: BASE, bootstrapProbe: "off" });
    await expect(api.exchangeLoginGrant("grant")).rejects.toMatchObject({ code: CODE });
  });

  it.each([
    ["the poll itself", refused, FAILED],
    [
      "the account behind the delivered tokens",
      (): Response => HttpResponse.json({ status: "fulfilled", access_token: "a", refresh_token: "r" }),
      "auth.qr.error.session_not_adopted",
    ],
  ])("by a QR sign-in: %s", async (_name, status, code) => {
    let generated = 0;
    server.use(
      http.post(`${BASE}/qr/generate/`, () => {
        generated += 1;
        return HttpResponse.json({ key: `k${generated}`, scan_url: "/s", expires_in: 60 });
      }),
      http.get(`${BASE}/qr/:key/status/`, status)
    );
    const { api, session } = createAuthRuntime({ baseUrl: BASE, bootstrapProbe: "off" });
    const flow = createQrLoginFlow({ api, onAuthenticated: session.setTokens, pollIntervalMs: 5 });
    await flow.start("login_request", "/");
    await expect.poll(() => flow.machine.getState()).toMatchObject({ step: "error", error: { code } });
    expect(session.getState().status).toBe("anonymous");
    flow.dispose();
  });

  it("is worded in every language", () => {
    expect(authI18nBundleEn[CODE]).toBe("Incorrect email or password.");
    expect(authI18nBundleEn[FAILED]).toBe("Sign-in failed. Try again.");
    for (const [locale, register] of [["ru", registerAuthI18nRu], ["es", registerAuthI18nEs]] as const) {
      const i18n = createI18n({ locale });
      register(i18n);
      expect(i18n.t(CODE)).not.toBe(CODE);
      expect(i18n.t(FAILED)).not.toBe(FAILED);
    }
  });
});
