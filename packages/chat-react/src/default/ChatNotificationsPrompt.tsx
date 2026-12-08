/**
 * ASK FOR NOTIFICATIONS AT A MOMENT THAT HAS EARNED THE QUESTION.
 *
 * ── Why not on page load ──────────────────────────────────────────────────
 *
 * A permission prompt on arrival is asked before the person knows what the
 * product is, so the honest answer is "no" — and `denied` is TERMINAL: the
 * browser will not ask again. Asking early spends the only chance there is.
 *
 * The moment this component waits for is the first message exchanged in the
 * open thread — sent or received: the thread's own `lastSeq` moving past where
 * it stood when the thread finished loading.
 *
 * ── Whose rules ───────────────────────────────────────────────────────────
 *
 * The decision is `@stapel/permissions-react`'s, the same layer every other
 * ask in the app goes through: the scenario `chat.message_exchanged` is
 * OPPORTUNISTIC, so it has its own 24 h cooldown (persisted, not per mount),
 * the first trigger shows at once, and a refusal evolves — the soft step says
 * where the switch is, a later one offers "don't show again". Only "Allow"
 * reaches `Notification.requestPermission`, inside the click; "Not now" is a
 * dismissal, not a refusal, so the one chance the browser gives is still
 * there tomorrow.
 *
 * ── Why it is a LINE and not a modal (D64) ────────────────────────────────
 *
 * A modal over a thread a second after the first message swallows every click
 * outside its own box — the composer, the message list, the other
 * conversation in the split. Nothing is gated behind this ask, so refusing to
 * answer must cost nothing. The scenario's surface is therefore `inline`: the
 * layer's dialog host leaves it alone, and this component draws it in the
 * thread's own flow, above the composer — an alert with its buttons on it.
 *
 * ── What it never does ────────────────────────────────────────────────────
 *
 * Ask twice in one mount, ask when the answer is already `granted`, or offer
 * a control that cannot work: in the refusal steps the Allow button is gone
 * and the sentence says where the site settings are.
 */
import { useEffect, useRef, useState } from "react";
import type { ReactElement } from "react";
import { Alert, Button, Space } from "antd";
import { spacing } from "@stapel/tokens";
import { useT } from "@stapel/core";
import type { PermissionBag, PermissionStatus as BagStatus } from "@stapel/core";
import {
  createPermissions,
  defineScenario,
  memoryPromptStore,
  PermissionsProvider,
  PermissionStatuses,
  usePermissionPrompt,
  usePermissions,
} from "@stapel/permissions-react";
import type { PermissionPlatform, PermissionScenario, PermissionStatus } from "@stapel/permissions-react";
import { CHAT_I18N_KEYS } from "../i18n/keys.js";

/** The chat's notification ask as a permissions-layer scenario. */
export const CHAT_NOTIFY_SCENARIO: PermissionScenario = defineScenario({
  id: "chat.message_exchanged",
  kind: "notifications",
  purpose: "opportunistic",
  surface: "inline",
});

export interface ChatNotificationsPromptProps {
  /**
   * The thread's high-water `seq`. The prompt opens the first time this moves
   * past the value it had when the thread finished LOADING — the first
   * message exchanged after that, in either direction.
   */
  readonly lastSeq: number;
  /**
   * Whether the thread has finished loading. Load-bearing: `lastSeq` is 0
   * both for "no history yet" and for "still reading", so without this the
   * history landing reads as an arrival and the prompt opens on page load.
   */
  readonly ready: boolean;
  /** Off entirely. A deployment that does not want the offer says so here. */
  readonly offered?: boolean;
  /**
   * A permission bag to render against instead of this browser — demos and
   * tests, which cannot put a real browser in each state. With one, the ask
   * runs on a private controller over the bag with nothing persisted.
   */
  readonly permission?: PermissionBag;
  /** The browser answered the Allow press: true when notifications are on. */
  readonly onResolved?: (granted: boolean) => void;
}

function fromBag(status: BagStatus): PermissionStatus {
  switch (status) {
    case "granted":
      return PermissionStatuses.granted();
    case "denied":
      return PermissionStatuses.denied;
    case "unsupported":
      return PermissionStatuses.unsupported("no_such_permission");
    default:
      return PermissionStatuses.canAsk;
  }
}

/** A platform over a supplied bag: the bag's `request` is called inside the click. */
function bagPlatform(read: () => PermissionBag): PermissionPlatform {
  return {
    status: () => Promise.resolve(fromBag(read().status)),
    request: () => read().request().then((next) => ({ status: fromBag(next), prompted: true })),
    openSettings: () => Promise.resolve(false),
  };
}

/** The old vocabulary on `data-stapel-permission`, so a host's test keeps reading it. */
function stamp(status: PermissionStatus): string {
  if (status.type === "can_ask") return "prompt";
  return status.type;
}

/**
 * The ask, and nothing else — no content is gated behind it. Renders `null`
 * until the value moment and whenever the layer has nothing to show.
 */
export function ChatNotificationsPrompt(props: ChatNotificationsPromptProps): ReactElement | null {
  const bag = useRef(props.permission);
  bag.current = props.permission;
  const [own] = useState(() =>
    props.permission === undefined
      ? null
      : createPermissions({
          platform: bagPlatform(() => bag.current as PermissionBag),
          store: memoryPromptStore(),
        })
  );
  const ask = <Ask {...props} />;
  return own === null ? ask : <PermissionsProvider permissions={own}>{ask}</PermissionsProvider>;
}

function Ask(props: ChatNotificationsPromptProps): ReactElement | null {
  const t = useT();
  const permissions = usePermissions();
  const prompt = usePermissionPrompt(CHAT_NOTIFY_SCENARIO.id);
  const [asked, setAsked] = useState(false);
  // The tide mark, taken the moment the thread is LOADED — not at mount.
  const baseline = useRef<number | null>(null);
  // Set by the Allow press: only then does the browser's answer reach onResolved.
  const allowed = useRef(false);
  const onResolved = useRef(props.onResolved);
  onResolved.current = props.onResolved;

  const { lastSeq, ready, offered } = props;
  useEffect(() => {
    if (!ready || offered === false) return;
    if (baseline.current === null) {
      baseline.current = lastSeq;
      return;
    }
    if (asked || lastSeq <= baseline.current) return;
    setAsked(true);
    void permissions.nudge(CHAT_NOTIFY_SCENARIO).then((outcome) => {
      if (allowed.current && outcome.type === "granted") onResolved.current?.(true);
    });
  }, [lastSeq, ready, offered, asked, permissions]);

  // A refusal step right after the Allow press is the browser's "no".
  const step = prompt?.step;
  useEffect(() => {
    if (allowed.current && step !== undefined && step !== "ask") {
      allowed.current = false;
      onResolved.current?.(false);
    }
  }, [step]);

  if (prompt === null || offered === false) return null;
  const refused = prompt.step !== "ask";
  const destructive = prompt.step === "denied_destructive";

  return (
    <Alert
      type={refused ? "warning" : "info"}
      showIcon
      closable={false}
      style={{ marginBottom: spacing[2] }}
      data-testid="chat-notifications-prompt"
      data-stapel-permission={stamp(prompt.status)}
      data-stapel-permission-step={prompt.step}
      title={t(CHAT_I18N_KEYS.notifyTitle)}
      description={
        <Space orientation="vertical" size={spacing[1]} style={{ display: "flex" }}>
          <span>{t(refused ? CHAT_I18N_KEYS.notifyDenied : CHAT_I18N_KEYS.notifyBody)}</span>
          <Space size={spacing[1]}>
            {refused ? null : (
              <Button
                type="primary"
                size="small"
                data-testid="chat-notifications-allow"
                data-analytics="none"
                data-analytics-reason="permission pre-prompt — the host app wraps this with its own tracked(); pairs carry no @stapel/analytics runtime dependency by architecture"
                onClick={() => {
                  allowed.current = true;
                  // Synchronous: the browser request starts inside this click.
                  prompt.answer("primary");
                }}
              >
                {t(CHAT_I18N_KEYS.notifyAllow)}
              </Button>
            )}
            {destructive ? (
              <Button
                size="small"
                type="text"
                data-testid="chat-notifications-never"
                data-analytics="none"
                data-analytics-reason="local-ui-suppress-permission-prompt"
                onClick={() => {
                  prompt.answer("secondary");
                }}
              >
                {t(CHAT_I18N_KEYS.notifyNever)}
              </Button>
            ) : null}
            {/* "Not now" never reaches the browser: a dismissal is not a
                refusal, and the one chance is still there tomorrow. */}
            <Button
              size="small"
              type="text"
              data-testid="chat-notifications-dismiss"
              data-analytics="none"
              data-analytics-reason="local-ui-dismiss-permission-prompt"
              onClick={() => {
                prompt.answer(destructive ? "dismiss" : "secondary");
              }}
            >
              {t(CHAT_I18N_KEYS.notifyNotNow)}
            </Button>
          </Space>
        </Space>
      }
    />
  );
}
