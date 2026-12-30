/**
 * `<SecuritySettings/>` — a single composed "Security" settings page,
 * grouping this pair's `default/security/*` widgets into named sections
 * (SPEC point 4). Each widget self-wraps in its OWN `<Card title=…>` (see
 * every widget's own module doc) — this component only supplies the page
 * title/subtitle and the section grouping, it renders no settings UI itself
 * and adds no new backend surface.
 *
 * Grouping (owner spec, exact order):
 *   (a) Contact info  — EmailChangePanel, PhoneChangePanel
 *   (b) Password       — PasswordChangePanel
 *   (c) Two-factor      — TotpManager, PasskeysManager
 *   (d) Devices & sessions — SessionsList, QrDeviceLinkPanel
 *   (e) Connected      — OAuthLinks
 *   (f) Extra verification — VerificationPreferences
 *   (g) Security log — AuditLogPanel
 *
 * Widgets over an optional server door gate themselves on capabilities
 * (`../model/doors.ts`): PasswordChangePanel, TotpManager and PasskeysManager
 * render nothing where their door is off, because the server does not mount
 * those routes there. The password group goes with its door, the two-factor
 * group when both of its doors are off.
 *
 * Until the server has said which doors it has, the page shows its title and one
 * placeholder: every section appears at once.
 *
 * Composed rather than left as ungrouped tabs because a host wiring
 * `@stapel/shell-react`'s nav needs ONE component per menu item — this reads
 * as one scrollable settings page with real section headings instead of a
 * flat stack (the client-port failure mode this rebuild fixes: no page
 * title, no per-section structure, a single `<Divider>`-separated blob). A
 * host that wants the pieces separately still can: every widget stays
 * individually exported from `./security/index.js`.
 */
import { Flex, Typography } from "antd";
import { SkinTheme } from "@stapel/tokens-antd/skin";
import { spacing } from "@stapel/tokens";
import { useRef } from "react";
import type { CSSProperties, ReactElement, ReactNode } from "react";
import { loadStateFromQuery, mapLoad, matchList, useT } from "@stapel/core";
import type { WebauthnBinding } from "../headless/Passkey.js";
import { AUTH_I18N_KEYS } from "../i18n/keys.js";
import { useKnownContactsToConfirm } from "../model/contactNotices.js";
import { useAuthDoor } from "../model/doors.js";
import { useCapabilities } from "../model/queries.js";
import { ContactReleasedNotice, ContactReleasedNoticePlaced } from "./ContactReleasedNotice.js";
import { SectionsWait } from "./FormWait.js";
import { AuditLogPanel } from "./security/AuditLogPanel.js";
import { EmailChangePanel } from "./security/EmailChangePanel.js";
import { OAuthLinks } from "./security/OAuthLinks.js";
import { PasskeysManager } from "./security/PasskeysManager.js";
import { PasswordChangePanel } from "./security/PasswordChangePanel.js";
import { PhoneChangePanel } from "./security/PhoneChangePanel.js";
import { QrDeviceLinkPanel } from "./security/QrDeviceLinkPanel.js";
import { SessionsList } from "./security/SessionsList.js";
import { TotpManager } from "./security/TotpManager.js";
import { VerificationPreferences } from "./security/VerificationPreferences.js";

/** Element-relative page padding — never a viewport measurement. */
const PAGE_STYLE: CSSProperties = {
  minHeight: "100%",
  padding: spacing[4],
  boxSizing: "border-box",
};

/** The same page, inside a frame that has already placed the edge — see
 * {@link SecuritySettingsProps.gutter}. The block padding stays: vertical
 * rhythm between a header and a page's first line is this page's own
 * business, and it is the INLINE half that was being paid twice. */
const PAGE_STYLE_IN_SHELL: CSSProperties = {
  ...PAGE_STYLE,
  paddingInline: 0,
};

export interface SecuritySettingsProps {
  /**
   * WHO OWNS THE PAGE EDGE.
   *
   * `"own"` (default, byte-compatible) keeps this page's own `spacing[4]`,
   * which is right for a screen mounted straight into a router with nothing
   * around it. `"shell"` says a page frame already placed that edge:
   * `@stapel/shell-react` pads its content box with `--stapel-page-gutter` (a
   * RESPONSIVE role — 4px on a phone, 24px on a desktop) and this page then
   * stacked a flat 16px inside it, so the security screen sat further in than
   * the header above it and the footer below it. The block padding is kept
   * either way; it is the inline half that was paid twice.
   *
   * A prop rather than a context read, for the reason the same prop on
   * `<CategoryPage>` and `<ListingDetailPane>` gives: whether there is a
   * gutter outside this component is a fact about the COMPOSITION, and the
   * composing surface is the only party that knows it.
   */
  readonly gutter?: "own" | "shell";
  /** Drives the passkeys section's `navigator.credentials.create()` ceremony
   * automatically when supplied — see `PasskeysManagerProps`. */
  readonly webauthnCreate?: WebauthnBinding;
  /** Runs an OAuth provider's SDK/popup and resolves the resulting
   * `access_token` for the connected-accounts section — see
   * `OAuthLinksProps`. Omit to disable "Connect". */
  readonly getOAuthAccessToken?: (providerId: string) => Promise<string>;
  /** Where a QR-linked device lands after it receives this session — see
   * `QrDeviceLinkPanelProps.redirectUrl`. Defaults to `/`. */
  readonly qrRedirectUrl?: string;
  /** Shared empty-state glyph override, applied to every sub-widget that
   * accepts one (sessions, passkeys, oauth). */
  readonly emptyIcon?: ReactNode;
  /** Extra step-up scopes to offer a decision about, beyond the one
   * stapel-auth protects itself — see `VerificationPreferencesProps.scopes`. */
  readonly verificationScopes?: readonly string[];
}

/** One grouped section: a heading + its widgets, stacked with `gap="middle"`
 * so each widget's own Card reads as a distinct block within the group. */
function Section(props: { heading: string; children: ReactNode }): ReactElement {
  return (
    <Flex vertical gap="middle" style={{ width: "100%" }}>
      <Typography.Title level={4} style={{ margin: 0 }}>
        {props.heading}
      </Typography.Title>
      {props.children}
    </Flex>
  );
}

/** Full security settings page: page title/subtitle, then the widgets in
 * grouped, titled sections — sessions, TOTP, passkeys, password, email/phone
 * change, connected accounts, QR device linking, and the audit log. */
export function SecuritySettings(props: SecuritySettingsProps = {}): ReactElement {
  const t = useT();
  const caps = useCapabilities();
  // Hide the whole "Connected accounts" group when this deployment has no
  // OAuth providers configured at all — a heading over an empty-state card
  // reading "no providers configured" is dead chrome for a real end user
  // (owner: this section should disappear, not explain itself). Stays
  // hidden while capabilities are still loading too, so the section never
  // flashes in only to vanish once caps resolves.
  //
  // A FAILED capabilities read is not an empty deployment, so it keeps the
  // section: silently deleting a security section because a request 404'd is
  // exactly the client incident, one level up from the list itself.
  // `<OAuthLinks/>` states the failure inside its own Card.
  //
  // The verdict is LATCHED because "loading" recurs: a query that errored
  // refetches when a new observer mounts, and an unlatched rule would hide
  // the section again on that refetch, unmount `<OAuthLinks/>`, and remount
  // it when the refetch fails — a visible flicker and a request loop.
  const verdict = matchList(
    mapLoad(loadStateFromQuery(caps), (c) => c.registration?.oauth ?? []),
    {
      loading: () => null,
      failed: () => true,
      empty: () => false,
      ready: () => true,
    }
  );
  const lastVerdict = useRef(false);
  if (verdict !== null) lastVerdict.current = verdict;
  const showConnected = lastVerdict.current;
  // The two-factor group holds two gated widgets; its heading shows once
  // either door is open and goes when both are closed (`../model/doors.ts`).
  const totpDoor = useAuthDoor("totp");
  const passkeyDoor = useAuthDoor("passkey");
  const showTwoFactor = totpDoor === "open" || passkeyDoor === "open";
  const passwordDoor = useAuthDoor("passwordManagement");
  const emailDoor = useAuthDoor("email");
  const phoneDoor = useAuthDoor("phone");
  // With both doors closed the group is there only to say what was removed.
  const removed = useKnownContactsToConfirm().length > 0;
  const showContact =
    emailDoor === "open" ||
    phoneDoor === "open" ||
    (removed && emailDoor === "closed" && phoneDoor === "closed");
  return (
    /* The security page paints its own ground. Every widget below is a
       self-wrapping `SkinTheme surface="bare"` card, so one `SkinTheme` here
       is what puts the whole page on the project's token palette instead of
       antd's stock blue (visual pass C11) and keeps its typography legible on
       a dark document (CF-1). */
    <SkinTheme
      surface="base"
      style={props.gutter === "shell" ? PAGE_STYLE_IN_SHELL : PAGE_STYLE}
      data-testid="security-settings-page"
    >
      <Flex
        vertical
        gap="large"
        style={{ width: "100%", maxWidth: "48rem", margin: "0 auto" }}
        data-testid="security-settings"
      >
      <div>
        <Typography.Title level={2} style={{ margin: 0 }}>
          {t(AUTH_I18N_KEYS.secPageTitle)}
        </Typography.Title>
        <Typography.Text type="secondary">{t(AUTH_I18N_KEYS.secPageSubtitle)}</Typography.Text>
      </div>

      <ContactReleasedNotice />

      {emailDoor === "pending" ? <SectionsWait /> : (
        <>
      {showContact && (
        <ContactReleasedNoticePlaced.Provider value={true}>
          <Section heading={t(AUTH_I18N_KEYS.secGroupContact)}>
            <EmailChangePanel />
            <PhoneChangePanel />
          </Section>
        </ContactReleasedNoticePlaced.Provider>
      )}

      {passwordDoor === "open" && (
        <Section heading={t(AUTH_I18N_KEYS.secGroupPassword)}>
          <PasswordChangePanel />
        </Section>
      )}

      {showTwoFactor && (
        <Section heading={t(AUTH_I18N_KEYS.secGroupTwoFactor)}>
          <TotpManager />
          <PasskeysManager
            {...(props.webauthnCreate !== undefined ? { webauthnCreate: props.webauthnCreate } : {})}
            {...(props.emptyIcon !== undefined ? { emptyIcon: props.emptyIcon } : {})}
          />
        </Section>
      )}

      <Section heading={t(AUTH_I18N_KEYS.secGroupDevices)}>
        <SessionsList {...(props.emptyIcon !== undefined ? { emptyIcon: props.emptyIcon } : {})} />
        <QrDeviceLinkPanel
          {...(props.qrRedirectUrl !== undefined ? { redirectUrl: props.qrRedirectUrl } : {})}
        />
      </Section>

      {showConnected && (
        <Section heading={t(AUTH_I18N_KEYS.secGroupConnected)}>
          <OAuthLinks
            {...(props.getOAuthAccessToken !== undefined
              ? { getAccessToken: props.getOAuthAccessToken }
              : {})}
            {...(props.emptyIcon !== undefined ? { emptyIcon: props.emptyIcon } : {})}
          />
        </Section>
      )}

      <Section heading={t(AUTH_I18N_KEYS.secGroupVerification)}>
        <VerificationPreferences
          {...(props.verificationScopes !== undefined
            ? { scopes: props.verificationScopes }
            : {})}
        />
      </Section>

      <Section heading={t(AUTH_I18N_KEYS.secGroupAudit)}>
          <AuditLogPanel />
        </Section>
        </>
      )}
      </Flex>
    </SkinTheme>
  );
}
