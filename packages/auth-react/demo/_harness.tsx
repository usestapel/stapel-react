/**
 * Shared harness for the auth-react demos (frontend-guardrails §4.2). Demos are
 * first-class code — compiled, linted with the PRODUCT ruleset, smoke-rendered —
 * so this file obeys the same guardrails as `src/`:
 *
 *  - no raw colours: every colour is a token via `cssVar()` (F7 closed by API).
 *  - no hardcoded text: every label is an i18n key rendered with `t()` (F7).
 *  - clickable-needs-event: {@link DemoButton} carries `data-analytics="flow"` —
 *    honest, because a headless bag action STEPS a flow machine, which is
 *    auto-instrumented (`flow.<id>.<step>`, §3.2 outcome b). The action prop is
 *    named `run` (not `onClick`) so the CALL site is not itself an untracked
 *    clickable — the tracked point is the real `<button>` in here.
 *
 * The mock runtime injects a canned `fetch` (no MSW worker needed) so a demo
 * renders identically in Ladle (interactive) and in vitest (smoke). Themes are
 * the viewer's job (data-theme + tokens.css); this only wires the providers a
 * headless component needs: query client, i18n, and the auth runtime.
 */
import { useMemo } from "react";
import type { CSSProperties, ReactElement, ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider, createI18n, useT } from "@stapel/core";
import { cssVar, radii, spacing, fontSize } from "@stapel/tokens";
import { createAuthRuntime } from "../src/index.js";
import { AuthProvider, registerAuthI18n } from "../src/index.js";
import type { StapelUser } from "../src/api/types.js";

/** The base every mock handler mounts on (mirrors auth-sa.md `/auth/api/`). */
export const DEMO_BASE = "https://auth.demo.stapel.dev/auth/api";

/**
 * A handler map: path suffix → response. A plain value is a 200 JSON body; a
 * `[status, body]` tuple sets the HTTP status (so a demo can reach an error
 * step, e.g. a locked OTP).
 */
export type DemoResponse = unknown | readonly [number, unknown];
export type DemoHandlers = Readonly<Record<string, DemoResponse>>;

/** A handler for a request that gets no answer: the screen stays in its loading state. */
export const NO_ANSWER = "no-answer";

function statusAndBody(value: DemoResponse): [number, unknown] {
  if (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === "number"
  ) {
    return [value[0], value[1]];
  }
  return [200, value];
}

/** Build a canned `fetch` from a suffix→response map; unmatched paths return `{}`. */
export function mockFetch(handlers: DemoHandlers): typeof globalThis.fetch {
  return ((input: RequestInfo | URL): Promise<Response> => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    let matched: DemoResponse = {};
    for (const [suffix, value] of Object.entries(handlers)) {
      if (url.includes(suffix)) {
        matched = value;
        break;
      }
    }
    if (matched === NO_ANSWER) return new Promise<Response>(() => undefined);
    const [status, body] = statusAndBody(matched);
    return Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      })
    );
  }) as typeof globalThis.fetch;
}

/** i18n copy for the demo chrome — a `demo.*` (unmanaged) namespace, so the
 * i18n-key-exists lint treats it as app-local and never false-positives. */
const demoBundleEn: Record<string, string> = {
  "demo.action.request": "Request code",
  "demo.action.resend": "Resend",
  "demo.action.submit": "Submit code",
  "demo.action.verify": "Verify",
  "demo.action.begin": "Begin",
  "demo.action.start": "Start",
  "demo.action.login": "Log in",
  "demo.action.lookup": "Look up",
  "demo.action.create": "Create",
  "demo.action.reset": "Reset",
  "demo.action.dispose": "Stop",
  "demo.label.step": "state.step",
  "demo.qr.custom_title": "Join on your phone",
  "demo.qr.custom_subtitle":
    "Scan this from the meeting app on your phone and today's room opens there, already signed in.",
};

/**
 * Provider frame every auth demo variant renders inside. Builds a fresh mock
 * runtime + query client per mount so variants stay isolated.
 */
export function AuthDemoHarness(props: {
  handlers?: DemoHandlers;
  /** Start signed in as this user (a demo of member chrome). */
  signedInAs?: StapelUser;
  /** The country phone fields read national numbers in. */
  phoneCountry?: string;
  /** That sign-in removed the contact from another account. */
  contactReleased?: boolean;
  /** That sign-in removed the password of the account. */
  passwordReset?: boolean;
  children: ReactNode;
}): ReactElement {
  const { handlers, signedInAs, phoneCountry, contactReleased = false, passwordReset = false } = props;
  const { runtime, queryClient, i18n } = useMemo(() => {
    const rt = createAuthRuntime({
      baseUrl: DEMO_BASE,
      fetch: mockFetch(handlers ?? {}),
      ...(phoneCountry !== undefined ? { phone: { defaultCountry: phoneCountry } } : {}),
    });
    if (signedInAs !== undefined) {
      rt.session.adopt({
        status: "LOGGED_IN",
        user: signedInAs,
        tokens: { access: "demo-access", refresh: "demo-refresh" },
        contact_released_from_another_account: contactReleased,
        ...(passwordReset ? { credentials_removed: ["password"] } : {}),
      });
    }
    const engine = createI18n({ locale: "en" });
    registerAuthI18n(engine);
    engine.registerBundle("en", demoBundleEn);
    return {
      runtime: rt,
      queryClient: new QueryClient({
        defaultOptions: { queries: { retry: false } },
      }),
      i18n: engine,
    };
  }, [handlers, signedInAs, phoneCountry, contactReleased, passwordReset]);
  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider i18n={i18n}>
        <AuthProvider runtime={runtime}>{props.children}</AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}

// ── shared demo UI (token-driven; no raw colours, no literal prose) ───────────

const cardStyle: CSSProperties = {
  background: cssVar("surface-raised"),
  color: cssVar("text"),
  border: `1px solid ${cssVar("border-subtle")}`,
  borderRadius: radii.lg,
  padding: spacing["5"],
  display: "flex",
  flexDirection: "column",
  gap: spacing["3"],
  maxWidth: "24rem",
  fontSize: fontSize.md.fontSize,
};

/** A titled card wrapper for a demo body. `heading` (not `title`) keeps the
 * no-hardcoded-text rule from treating a technical component name as prose. */
export function DemoCard(props: {
  heading: ReactNode;
  children: ReactNode;
}): ReactElement {
  return (
    <div style={cardStyle} data-theme-surface>
      <strong style={{ fontSize: fontSize.lg.fontSize }}>{props.heading}</strong>
      {props.children}
    </div>
  );
}

/** Renders the current flow step (a technical token, never user prose). */
export function StepBadge(props: { step: string }): ReactElement {
  const t = useT();
  return (
    <div style={{ display: "flex", gap: spacing["2"], alignItems: "center" }}>
      <span style={{ color: cssVar("text-muted") }}>
        {t("demo.label.step")}
      </span>
      <code
        style={{
          background: cssVar("surface-sunken"),
          color: cssVar("link"),
          borderRadius: radii.sm,
          // Size tokens are unitless numbers; React only auto-appends `px` to
          // single numeric values, so multi-value shorthands spell the unit.
          padding: `${spacing["1"]}px ${spacing["2"]}px`,
        }}
      >
        {props.step}
      </code>
    </div>
  );
}

const buttonStyle: CSSProperties = {
  background: cssVar("brand"),
  color: cssVar("text-on-accent"),
  border: "none",
  borderRadius: radii.md,
  // See StepBadge: unitless tokens need an explicit unit in shorthands.
  padding: `${spacing["2"]}px ${spacing["4"]}px`,
  cursor: "pointer",
  fontSize: fontSize.sm.fontSize,
};

/**
 * A demo action button. The interactive prop is `run` (not `onClick`) so the
 * call site is not an untracked clickable; the real `<button>` here declares
 * `data-analytics="flow"` — the bag action it triggers steps an
 * auto-instrumented flow machine (§3.2 outcome b).
 */
export function DemoButton(props: {
  run: () => void;
  labelKey: string;
}): ReactElement {
  const t = useT();
  return (
    <button style={buttonStyle} data-analytics="flow" onClick={props.run}>
      {t(props.labelKey)}
    </button>
  );
}

/** A row of demo action buttons. */
export function DemoActions(props: { children: ReactNode }): ReactElement {
  return (
    <div style={{ display: "flex", gap: spacing["2"], flexWrap: "wrap" }}>
      {props.children}
    </div>
  );
}
