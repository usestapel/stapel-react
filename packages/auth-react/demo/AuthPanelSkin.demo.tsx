/**
 * The DEFAULT SKIN, in the viewer — because the default skin is the product.
 *
 * Until now this package's demos all documented the headless bags, which is
 * the layer a host replaces. The layer a host SHIPS had no entry here at all,
 * so the two things the owner found by opening a live product — a desktop
 * modal on a phone, and a passkey journey that put two of our screens in front
 * of the system prompt — were invisible to every introspection surface the
 * repo has.
 *
 * Drag the viewer's width control across 768px: the alt-method dialog is a
 * bottom sheet below it and a centred modal at or above it. That decision is
 * not in this file, and it is not in `AuthPanel` either — it is
 * `@stapel/tokens-antd/skin`'s, once, for the whole fleet.
 */
import type { ReactElement } from "react";
import { defineDemo } from "@stapel/showcase";
import { spacing } from "@stapel/tokens";
import { SkinTheme } from "@stapel/tokens-antd/skin";
import { AuthPanel } from "../src/default/index.js";
import { AuthDemoHarness, NO_ANSWER } from "./_harness.js";
import type { DemoHandlers } from "./_harness.js";
import { AlreadySignedIn } from "../src/default/AlreadySignedIn.js";
import { ConfirmContactStep } from "../src/default/ConfirmContactStep.js";
import type { StapelUser } from "../src/api/types.js";
import { ME } from "./fixtures.js";

function method(
  id: string,
  placement: "main" | "bottom" | "overflow",
  order: number
): Record<string, unknown> {
  return {
    id,
    enabled: true,
    placement,
    order,
    interaction: placement === "main" ? "inline" : id === "oauth" ? "redirect" : "modal",
    icon_svg: "",
    can_login: true,
    can_register: id === "email",
  };
}

const CAPABILITIES = {
  registration: {
    phone: false,
    email: true,
    password: false,
    oauth: [],
    sso: false,
    anonymous: true,
  },
  login: {
    phone: true,
    email: true,
    password: true,
    oauth: [],
    sso: false,
    qr: true,
    passkey: true,
    magic_link: false,
  },
  methods: [
    method("email", "main", 0),
    method("phone", "main", 1),
    method("qr", "bottom", 0),
    method("passkey", "bottom", 1),
    method("password", "overflow", 0),
  ],
};

const handlers: DemoHandlers = {
  "/capabilities/": CAPABILITIES,
  // The passkey ceremony begins for real off the button; whether a prompt
  // appears is the browser's business, and in a viewer with no WebAuthn the
  // skin says so in the fallback sheet instead of spinning forever.
  "/passkey/authenticate/begin/": {
    session_key: "sess_demo",
    options: { challenge: "AQIDBA", rpId: "stapel.dev" },
  },
  "/otp/request/": { sent: true, retry_after: 30 },
};

function AuthPanelSkinDemo(): ReactElement {
  return (
    <AuthDemoHarness handlers={handlers}>
      <div style={{ maxWidth: 420, margin: "0 auto" }}>
        <AuthPanel />
      </div>
    </AuthDemoHarness>
  );
}

/**
 * The screen as a person meets it after being signed out mid-session — the
 * zone-A notice is a PROP, so this closure genuinely starts in that state
 * rather than reaching it by a click a static shot never performs.
 */
function AuthPanelRevokedDemo(): ReactElement {
  return (
    <AuthDemoHarness handlers={handlers}>
      <div style={{ maxWidth: 420, margin: "0 auto" }}>
        <AuthPanel
          notice={{ type: "warning", key: "error.401.refresh_revoked" }}
        />
      </div>
    </AuthDemoHarness>
  );
}

const phoneFirst: DemoHandlers = {
  ...handlers,
  "/capabilities/": {
    ...CAPABILITIES,
    methods: [method("phone", "main", 0), method("email", "main", 1)],
  },
  "/phone/request/": { target: "+49 ••• ••67 89", resend_cooldown_seconds: 30 },
};

function AuthPanelPhoneDemo(): ReactElement {
  return (
    <AuthDemoHarness handlers={phoneFirst} phoneCountry="DE">
      <div style={{ maxWidth: 420, margin: "0 auto" }}>
        <AuthPanel />
      </div>
    </AuthDemoHarness>
  );
}

function AuthPanelRegisterDemo(): ReactElement {
  return (
    <AuthDemoHarness handlers={handlers}>
      <div style={{ maxWidth: 420, margin: "0 auto" }}>
        <AuthPanel variant="register" />
      </div>
    </AuthDemoHarness>
  );
}

const loading: DemoHandlers = { ...handlers, "/capabilities/": NO_ANSWER };
const failed: DemoHandlers = {
  ...handlers,
  "/capabilities/": [503, { localizable_error: "error.503.unavailable", error: "Unavailable.", params: {} }],
};

/** Before the server has said what it offers, and when it did not say. */
function AuthPanelWaitDemo(props: { handlers: DemoHandlers }): ReactElement {
  return (
    <AuthDemoHarness handlers={props.handlers}>
      <div style={{ maxWidth: 420, margin: "0 auto" }}>
        <AuthPanel />
      </div>
    </AuthDemoHarness>
  );
}

const noop = (): void => undefined;

/** The step on its own: in the panel it follows a request, which a static shot never makes. */
function AlreadySignedInDemo(): ReactElement {
  return (
    <AuthDemoHarness handlers={handlers}>
      <SkinTheme surface="raised" style={{ maxWidth: 420, margin: "0 auto", padding: spacing[6] }}>
        <AlreadySignedIn
          channel="email"
          user={ME as unknown as StapelUser}
          mismatch={false}
          entered=""
          pending={undefined}
          onContinue={noop}
          onSignOut={noop}
          data-analytics="flow"
        />
      </SkinTheme>
    </AuthDemoHarness>
  );
}

const NEW_ACCOUNT = { ...ME, is_email_verified: false } as unknown as StapelUser;
const signedUp: DemoHandlers = {
  ...handlers,
  "/me/": NEW_ACCOUNT,
  "/email/request/": { message: "sent", target: "•••" },
};

/** The step on its own: in the panel it follows a sign-up. */
function ConfirmContactDemo(): ReactElement {
  return (
    <AuthDemoHarness handlers={signedUp} signedInAs={NEW_ACCOUNT}>
      <SkinTheme surface="raised" style={{ maxWidth: 420, margin: "0 auto", padding: spacing[6] }}>
        <ConfirmContactStep
          contact={{ channel: "email", value: NEW_ACCOUNT.email ?? "" }}
          headingLevel={3}
          onDone={noop}
          data-analytics="flow"
        />
      </SkinTheme>
    </AuthDemoHarness>
  );
}

export default defineDemo({
  id: "auth.auth-panel-skin",
  title: "Sign-in screen (default skin)",
  description:
    "The shipped sign-in surface. Picking an alt method opens the fleet's dialog — a bottom sheet under 768px, a centred modal at or above it. Picking Passkey raises the system prompt immediately and opens nothing of ours unless the ceremony fails.",
  component: AuthPanel,
  covers: ["AuthProvider", "PasswordlessLogin", "PasswordLogin", "PasswordRegister", "PasskeyLogin", "MagicLink", "SsoDiscovery", "AnonymousSession"],
  variants: {
    default: {
      description:
        "Email/phone tabs, a bottom row (QR + passkey), and the overflow menu that opens the shared dialog.",
      step: "chooseMethod",
      render: () => <AuthPanelSkinDemo />,
    },
    register: {
      description: "The registration surface: only the channels that deanonymize.",
      step: "register",
      render: () => <AuthPanelRegisterDemo />,
    },
    loading: {
      description: "The server has not said yet what it offers: the form's shape, no field and no method.",
      step: "loading",
      render: () => <AuthPanelWaitDemo handlers={loading} />,
    },
    failed: {
      description: "That read failed. It is repeated by itself; Try again repeats it at once.",
      step: "loadFailed",
      render: () => <AuthPanelWaitDemo handlers={failed} />,
    },
    phone: {
      description:
        "Signing in by phone: the project's country supplies the + and the dial code, and any common way of writing the number is accepted.",
      step: "phone",
      viewport: "phone",
      render: () => <AuthPanelPhoneDemo />,
    },
    "already-signed-in": {
      description:
        "A code asked for in a browser that is signed in already: who that is, with Continue and Sign out.",
      step: "alreadySignedIn",
      viewport: "phone",
      render: () => <AlreadySignedInDemo />,
    },
    "confirm-contact": {
      description:
        "After a sign-up with a password: the code sent to the contact, another address, or \"Not now\".",
      step: "confirmContact",
      viewport: "phone",
      render: () => <ConfirmContactDemo />,
    },
    "session-revoked": {
      description:
        "Phone width, arrived at from a session that ended: the reason is stated above the form instead of leaving a person to wonder why they are here.",
      step: "notice",
      viewport: "phone",
      render: () => <AuthPanelRevokedDemo />,
    },
  },
});
