/**
 * `<CallsProvider>` — the ring, mounted once, for the whole app.
 *
 * A call arrives while the callee is doing something else. That is the only
 * case there is: nobody sits on a chat thread waiting to be rung. A ringing UI
 * that lives inside the thread rings for the one person who was already
 * looking at it, which is the same as not ringing at all — so this provider
 * goes at the app root, beside the query client, and every page below it can
 * be interrupted.
 *
 * It is HEADLESS. It renders `children` and nothing else; `<IncomingCallOverlay>`
 * in `/default` is what draws the state it publishes. A host that wants its own
 * overlay reads {@link useIncomingCall} and draws whatever it likes.
 *
 * ── What it owns ─────────────────────────────────────────────────────────
 *
 * 1. **The subscription** to `video:user:<id>` — but only when a
 *    `<RealtimeProvider>` and a socket origin are both present. Without them
 *    the provider still works, off the REST read alone: later, not broken.
 * 2. **The repair.** `GET /calls/active` on mount and on every realtime
 *    RECONNECT. The stream is best-effort by contract, so a dropped
 *    `call.incoming` is a call that never rang and a dropped `call.ended` is a
 *    ring that never stops. Re-reading on reconnect is what makes both
 *    self-healing rather than permanent.
 * 3. **The clock.** The ring ends on the SERVER's `expires_at`, mirrored
 *    locally — the frame is the confirmation, not the trigger.
 * 4. **The way back in.** After a page reload the grant is gone; the provider
 *    asks for a new one with this tab's `clientSessionId`, and the server
 *    refuses it when the call belongs to another session.
 * 5. **Cross-tab arbitration.** Every tab shows the overlay; exactly one rings
 *    aloud, and a verdict anywhere dismisses it everywhere.
 * 6. **The out-of-focus channel.** A browser notification and a vibration when
 *    the page is hidden, because a backgrounded tab has a socket and no eyes.
 *
 * ── What it deliberately does NOT own ────────────────────────────────────
 *
 * The media session. `<CallPanel>` connects to the SFU; this provider hands
 * over the token and the url and stays out of it. Two components with an
 * opinion about when a `Room` is connected is how a call gets torn down by the
 * thing that was supposed to be watching it.
 *
 * It also does not decide whether calling is OFFERED anywhere. A thread header
 * knows whether this pair of people may talk; this provider knows whether a
 * call is happening. `<StartCallButton>` in `@stapel/chat-react` is the former
 * and takes a callback — which is how the two packages cooperate without
 * chat-react depending on a media SDK to draw a button.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactElement, ReactNode } from "react";
import { useT } from "@stapel/core";
import type { CallResponse, CallTokenResponse } from "../api/types.js";
import { VIDEO_I18N_KEYS } from "../i18n/keys.js";
import { useVideoApi, useVideoRuntime } from "../model/context.js";
import {
  useActiveCall,
  useCallActions,
} from "../model/callQueries.js";
import type { CallActionsBag } from "../model/callQueries.js";
import {
  callInboxSocketUrl,
  callInboxStreamKey,
  decodeCallEvent,
} from "../model/callInbox.js";
import type { CallFrameLike, CallInboxEvent } from "../model/callInbox.js";
import {
  callRole,
  isCallBusy,
  isCallHeldElsewhere,
  isCallStateConflict,
  isJoinInterrupted,
  isRinging,
  otherPartyId,
} from "../model/calls.js";
import { openCallTabBus } from "../model/callTabs.js";
import type { CallTabBus } from "../model/callTabs.js";

/** The media credential for the call this browser is IN. Held in memory only,
 * and never written anywhere: it is a bearer credential for a room, and a
 * `localStorage` copy of it outlives the call it was minted for. */
export interface CallGrant {
  readonly token: string;
  readonly url: string;
  /** Taken up without a gesture on this page (a rejoin): enter with the
   * microphone and camera off. */
  readonly resumed?: boolean;
}

/**
 * The grant plus the call it was minted FOR.
 *
 * Internal, and the reason this type exists at all: a bearer credential for a
 * room is only meaningful next to the call it belongs to. Held anonymously, a
 * grant could only be cleared by "there is no call right now" — which is true
 * for one frame every time a read is in flight, and clearing it there tore
 * down live calls (see the withdrawal effect below).
 */
interface HeldGrant extends CallGrant {
  readonly callId: string;
}

/** What the whole app can see about the call in progress. */
export interface CallsState {
  /** The live call, or `undefined`. */
  readonly call: CallResponse | undefined;
  /** Which side this viewer is on. */
  readonly role: "caller" | "callee" | undefined;
  /** The other person's user id — what a host resolves a name for. */
  readonly peerId: string | undefined;
  /** Ringing, and this viewer is the one being rung. */
  readonly incoming: boolean;
  /** Ringing, and this viewer placed it — the "calling" state. */
  readonly outgoing: boolean;
  /** Answered: the media session should be up. */
  readonly connected: boolean;
  /** The grant for the connected call, once this browser holds one. */
  readonly grant: CallGrant | undefined;
  /** Should THIS tab make a sound? False in every tab but one. */
  readonly ringsAloud: boolean;
  /** Milliseconds left on the ring, against the server's deadline. */
  readonly ringRemainingMs: number | undefined;
  /** The live call is held by another device or tab of this person: it was
   * answered there, or the server refused this session a token for it. */
  readonly heldElsewhere: boolean;
  /** The first read is still in flight. */
  readonly loading: boolean;
  readonly error: unknown;
}

export interface CallsApi extends CallsState {
  /** Ring somebody in a conversation. Resolves with the grant. */
  readonly place: (args: {
    calleeId: string;
    threadKey?: string;
    media?: "audio" | "video";
  }) => Promise<CallTokenResponse>;
  readonly accept: () => Promise<void>;
  readonly decline: () => Promise<void>;
  readonly hangup: () => Promise<void>;
  /** Re-mint the media grant — what a manual Reconnect uses. Resolves with
   * `undefined`, and ends the call here, when the server says it is over. */
  readonly remint: () => Promise<CallGrant | undefined>;
  /** Re-read `/calls/active`. Wired to reconnect already; exposed so a host
   * can pin it to its own "came back online" signal too. */
  readonly refresh: () => void;
  /** This call is over, on evidence other than a frame — a deleted media room.
   * Closes it in this browser without a server write. */
  readonly markEnded: (callId: string) => void;
  readonly gate: CallActionsBag["gate"];
}

const CallsContext = createContext<CallsApi | null>(null);

/**
 * The call in progress, from anywhere below `<CallsProvider>`.
 *
 * Throws when no provider is mounted, rather than answering an idle state: a
 * button that silently does nothing because somebody forgot the provider is
 * the failure this whole wave exists to prevent, and it would look exactly
 * like "nobody is calling".
 */
export function useCalls(): CallsApi {
  const value = useContext(CallsContext);
  if (value === null) {
    throw new Error(
      "useCalls() requires <CallsProvider> above it. Mount it once at the app " +
        "root — a call arrives while the person is on some other page, so a " +
        "provider mounted per-screen rings only for whoever was already looking."
    );
  }
  return value;
}

/**
 * The ringing half, for an overlay.
 *
 * A separate hook from {@link useCalls} because it is what a host's own
 * overlay needs and nothing more — a component that only draws a ring should
 * not be able to hang up a call by autocomplete.
 */
export function useIncomingCall(): {
  readonly call: CallResponse | undefined;
  readonly peerId: string | undefined;
  readonly incoming: boolean;
  readonly outgoing: boolean;
  readonly ringsAloud: boolean;
  readonly remainingMs: number | undefined;
  readonly accept: () => Promise<void>;
  readonly decline: () => Promise<void>;
  readonly cancel: () => Promise<void>;
} {
  const calls = useCalls();
  return {
    call: calls.call,
    peerId: calls.peerId,
    incoming: calls.incoming,
    outgoing: calls.outgoing,
    ringsAloud: calls.ringsAloud,
    remainingMs: calls.ringRemainingMs,
    accept: calls.accept,
    decline: calls.decline,
    // The caller's "cancel" IS a hangup — a call the callee never answered
    // ends rather than being missed, because somebody was there and stopped
    // waiting. One verb, two words for it depending on which end you are on.
    cancel: calls.hangup,
  };
}

export interface CallsProviderProps {
  readonly children: ReactNode;
  /** This viewer's user id. Required: every decision here — am I the caller or
   * the callee, which inbox is mine — is about identity, and a provider that
   * guessed would ring the wrong person. */
  readonly userId: string | undefined;
  /** The WebSocket origin, e.g. `wss://api.example.com`. Falls back to the
   * runtime's. Absent, the provider runs REST-only and says so through
   * `live: false` — it never falls back to a hidden poll. */
  readonly wsOrigin?: string;
  /** Turn the whole thing off — for a page or a build where calling is not
   * offered. The provider still renders children. */
  readonly enabled?: boolean;
  /** Ask the browser for notification permission and show one while the page
   * is hidden. Default on; a host that has its own notification policy turns
   * it off rather than fighting it. */
  readonly notifyWhenHidden?: boolean;
  /**
   * Take up, without a click, the live call this tab's `clientSessionId`
   * holds — after a page reload, or after a `video_call_busy` refusal. Default
   * on; it does nothing when the runtime has no `clientSessionId`. It relies on
   * the server refusing a token to any other session: turn it off against a
   * backend that does not.
   */
  readonly rejoinOnMount?: boolean;
  /**
   * How this provider is fed live frames — the TRANSPORT SEAM, not a test
   * hook.
   *
   * The headless entry imports no socket package: `@stapel/realtime` is the
   * fleet's one reconnect/close-code runtime and it lives in the `/default`
   * skin, exactly as the lobby's does. So `<LiveCallsProvider>` (from
   * `@stapel/video-react/default`) is this provider with the realtime
   * subscription supplied, and a host on its own transport passes its own
   * implementation here.
   *
   * Absent, the provider is REST-only: it still holds the call, still ends the
   * ring on the server's deadline, and still repairs on every refresh — it
   * just learns about a new one on the next read rather than immediately. That
   * is a stated degradation, never a hidden poll.
   *
   * `onReconnected` is the one the whole design leans on: a socket that came
   * back missed whatever happened while it was away, and re-reading
   * `/calls/active` is the only thing that turns that from a permanent wrong
   * state into a two-second one.
   */
  readonly subscribe?: (args: {
    streamKey: string;
    url: string | undefined;
    onFrame: (frame: CallFrameLike) => void;
    onReconnected: () => void;
  }) => () => void;
  /** Cross-tab bus factory. Swapped in tests; a host has no reason to. */
  readonly openBus?: typeof openCallTabBus;
}

export function CallsProvider(props: CallsProviderProps): ReactElement {
  const {
    children,
    userId,
    enabled = true,
    notifyWhenHidden = true,
    rejoinOnMount = true,
    subscribe,
    openBus = openCallTabBus,
  } = props;
  const runtime = useVideoRuntime();
  const wsOrigin = props.wsOrigin ?? runtime.wsOrigin;

  const active = useActiveCall({ enabled: enabled && userId !== undefined });
  const actions = useCallActions();
  const api = useVideoApi();
  const session = runtime.clientSessionId;
  const [held, setHeld] = useState<HeldGrant | undefined>(undefined);
  const heldRef = useRef<HeldGrant | undefined>(undefined);
  heldRef.current = held;
  // The ref moves with the call, not with the next render: a frame handled in
  // between has to see that this tab already holds the grant.
  const hold = useCallback((next: HeldGrant | undefined): void => {
    heldRef.current = next;
    setHeld(next);
  }, []);
  const grant = useMemo<CallGrant | undefined>(
    () =>
      held === undefined
        ? undefined
        : {
            token: held.token,
            url: held.url,
            ...(held.resumed === true ? { resumed: true } : {}),
          },
    [held]
  );
  const [ringOwner, setRingOwner] = useState<string | undefined>(undefined);
  const [remaining, setRemaining] = useState<number | undefined>(undefined);

  // Calls known to be over. A read that still answers one of them is older
  // than the news.
  const [endedIds, setEndedIds] = useState<ReadonlySet<string>>(new Set());
  const endedRef = useRef(new Set<string>());
  const [elsewhereId, setElsewhereId] = useState<string | undefined>(undefined);

  const call =
    active.call !== undefined && !endedIds.has(String(active.call.id))
      ? active.call
      : undefined;
  const callId = call?.id;
  const role = call !== undefined ? callRole(call, userId) : undefined;
  const ringing = isRinging(call);

  // ── the repair read, on mount and on reconnect ──────────────────────────
  const refresh = active.refetch;

  // ── the cross-tab bus ───────────────────────────────────────────────────
  const busRef = useRef<CallTabBus | null>(null);
  const [dismissed, setDismissed] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (!enabled) return undefined;
    const bus = openBus((message) => {
      // NOT MINE. The bus is per-origin and an origin is not a person: two
      // accounts on one browser share every message, and the other party's
      // page dismissing its incoming call used to dismiss this one's live
      // call. A message that names no user is from an older tab and is
      // treated as it always was — a mismatch is ignored, an absence is not a
      // mismatch.
      if (
        message.user !== undefined &&
        userId !== undefined &&
        message.user !== userId
      ) {
        return;
      }
      if (message.kind === "claim") {
        // Somebody else got there first. Show the overlay; make no sound.
        setRingOwner((current) => current ?? message.from);
      } else {
        // Dealt with in another tab. Close here without a round trip, and
        // re-read so this tab's cache agrees with the server rather than with
        // a sibling's word.
        setDismissed(message.callId);
        refresh();
      }
    });
    busRef.current = bus;
    return () => {
      busRef.current = null;
      bus.close();
    };
  }, [enabled, openBus, refresh, userId]);

  // Claim the sound for a ring this tab has not seen before. The FIRST tab to
  // claim wins; there is no election, because the answer only has to be "one
  // of them" and every mechanism that would make it "the right one" costs more
  // than it buys and gets a tab wrong on session restore.
  const claimedFor = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!ringing || callId === undefined || role !== "callee") return;
    if (claimedFor.current === callId) return;
    claimedFor.current = callId;
    const bus = busRef.current;
    if (bus === null) {
      setRingOwner(undefined);
      return;
    }
    setRingOwner((current) => current ?? bus.id);
    bus.post({
      kind: "claim",
      callId,
      from: bus.id,
      ...(userId !== undefined ? { user: userId } : {}),
    });
  }, [ringing, callId, role, userId]);

  // A ring that is over releases the claim, or the next call in this tab is
  // silent forever.
  useEffect(() => {
    if (ringing) return;
    claimedFor.current = undefined;
    setRingOwner(undefined);
  }, [ringing]);

  const announceResolved = useCallback(
    (id: string): void => {
      const bus = busRef.current;
      if (bus === null) return;
      bus.post({
        kind: "resolved",
        callId: id,
        from: bus.id,
        // Whose dismissal this is — see `CallTabMessage.user`.
        ...(userId !== undefined ? { user: userId } : {}),
      });
    },
    [userId]
  );

  // ── the end of a call ───────────────────────────────────────────────────
  const activeRef = useRef(active);
  activeRef.current = active;
  const markEnded = useCallback(
    (id: string): void => {
      endedRef.current.add(id);
      setEndedIds(new Set(endedRef.current));
      if (heldRef.current?.callId === id) hold(undefined);
      const current = activeRef.current;
      if (current.call !== undefined && String(current.call.id) === id) {
        current.setCall(null);
      }
      refresh();
    },
    [hold, refresh]
  );

  // ── the way back into a call ────────────────────────────────────────────
  const joining = useRef(new Set<string>());
  const accepting = useRef<string | undefined>(undefined);
  // Calls this browser is hanging up or declining right now.
  const leaving = useRef(new Set<string>());
  // The next read answered after this stamp is looked at for a call to take
  // up: the mount's own read at first, the re-read after a busy refusal later.
  const [mountedAt] = useState(() => Date.now() - 1);
  const rejoinAfter = useRef<number | undefined>(mountedAt);

  const rejoin = useCallback(
    (id: string): void => {
      if (!rejoinOnMount || session === undefined) return;
      if (
        joining.current.has(id) ||
        accepting.current === id ||
        heldRef.current?.callId === id
      ) {
        return;
      }
      joining.current.add(id);
      void api
        .callToken(id, { client_session_id: session })
        .then(
          (next) => {
            if (
              endedRef.current.has(id) ||
              leaving.current.has(id) ||
              heldRef.current?.callId === id
            ) {
              return;
            }
            setElsewhereId(undefined);
            hold({ callId: id, token: next.token, url: next.url, resumed: true });
          },
          (error: unknown) => {
            // A second interrupted answer means the place in the call is gone.
            if (isCallStateConflict(error) || isJoinInterrupted(error)) {
              markEnded(id);
            } else if (isCallHeldElsewhere(error)) {
              setElsewhereId(id);
            } else {
              // Not a verdict about the call: ask again on the next read.
              rejoinAfter.current = activeRef.current.updatedAt;
            }
          }
        )
        .finally(() => {
          joining.current.delete(id);
        });
    },
    [api, session, rejoinOnMount, hold, markEnded]
  );

  useEffect(() => {
    const after = rejoinAfter.current;
    if (after === undefined || active.loading || active.updatedAt <= after) return;
    rejoinAfter.current = undefined;
    if (call === undefined) return;
    // A callee's ring has no token to take: theirs comes from accepting it.
    if (call.state === "accepted" || (ringing && role === "caller")) {
      rejoin(String(call.id));
    }
  }, [active.loading, active.updatedAt, call, ringing, role, rejoin]);

  // Decline and hang-up: a token answered while the write is on its way is not
  // taken, and afterwards the call is over here.
  const leave = useCallback(
    async (
      id: string,
      write: (callId: string) => Promise<unknown>
    ): Promise<void> => {
      leaving.current.add(id);
      try {
        await write(id);
        markEnded(id);
        announceResolved(id);
      } catch (error) {
        // Still on: let the next read take it up again.
        rejoinAfter.current = activeRef.current.updatedAt;
        throw error;
      } finally {
        leaving.current.delete(id);
      }
    },
    [markEnded, announceResolved]
  );

  // A busy refusal means there is a call this browser may not know about.
  const recoverFromBusy = useCallback(
    (error: unknown): void => {
      if (!isCallBusy(error)) return;
      rejoinAfter.current = activeRef.current.updatedAt;
      refresh();
    },
    [refresh]
  );

  // ── the realtime subscription ───────────────────────────────────────────
  const onEvent = useCallback(
    (event: CallInboxEvent): void => {
      // Every arm ends in a re-read rather than in a locally-built row. An
      // `incoming` frame carries five fields and the row carries thirteen;
      // synthesising the rest would put a fabricated `state` on screen, and
      // the re-read is the same call that repairs a frame we never got.
      switch (event.kind) {
        case "incoming":
          refresh();
          return;
        case "accepted": {
          // `answeredBySession` is on the callee's inbox only.
          const by = event.answeredBySession;
          if (by !== undefined && heldRef.current?.callId !== event.callId) {
            if (session !== undefined && by === session) {
              rejoin(event.callId);
            } else if (session !== undefined || by !== null) {
              setElsewhereId(event.callId);
              setDismissed(event.callId);
            }
          }
          refresh();
          return;
        }
        case "declined":
        case "ended":
          // THE END, and the only frame that withdraws a grant. Named by call
          // id, because a frame about a call this browser is not in must not
          // take the credential for the one it is in — the same rule
          // `applyCallEvent` keeps for the row.
          markEnded(event.callId);
          return;
        default:
          return;
      }
    },
    [refresh, rejoin, markEnded, session]
  );

  const streamKey = userId !== undefined ? callInboxStreamKey(userId) : undefined;
  const url =
    wsOrigin !== undefined && wsOrigin.length > 0
      ? callInboxSocketUrl(wsOrigin)
      : undefined;

  useEffect(() => {
    if (!enabled || subscribe === undefined || streamKey === undefined) {
      return undefined;
    }
    return subscribe({
      streamKey,
      url,
      onFrame: (frame) => {
        const event = decodeCallEvent(frame);
        if (event !== undefined) onEvent(event);
      },
      onReconnected: refresh,
    });
  }, [enabled, subscribe, streamKey, url, onEvent, refresh]);

  // ── the ring clock ──────────────────────────────────────────────────────
  useEffect(() => {
    if (!ringing || call === undefined) {
      setRemaining(undefined);
      return undefined;
    }
    const compute = (): void => {
      const expires = call.expires_at;
      if (expires === null || expires === undefined) {
        setRemaining(undefined);
        return;
      }
      const at = Date.parse(expires);
      setRemaining(Number.isNaN(at) ? undefined : Math.max(0, at - Date.now()));
    };
    compute();
    const timer = setInterval(compute, 250);
    return () => {
      clearInterval(timer);
    };
  }, [ringing, call]);

  // ── the out-of-focus channel ────────────────────────────────────────────
  const incoming =
    ringing && role === "callee" && callId !== undefined && dismissed !== callId;
  const t = useT();
  useNotifyWhenHidden(
    incoming && notifyWhenHidden,
    callId,
    t(VIDEO_I18N_KEYS.callIncomingTitle)
  );

  /**
   * THE GRANT OUTLIVES A BLIP AND NOT AN END.
   *
   * This effect used to be one line — `if (call === undefined)
   * setGrant(undefined)` — and that line ended live calls. `call` is absent
   * for a frame every time a read is in flight and answers `{call: null}`
   * between two truths, and for a frame every time a sibling tab's `resolved`
   * lands while this one is connecting. Dropping the credential there is
   * unrecoverable: the next read brings the call back and there is no token
   * left to be in it with, so the in-call screen unmounts, the room
   * disconnects, and nothing ever puts it back.
   *
   * What the grant is now cleared by:
   *
   *  - an END the server states — `call.ended` / `call.declined` above, or
   *    this browser's own decline/hangup;
   *  - a DIFFERENT call becoming the live one, because a grant names one call;
   *  - an absence CONFIRMED by a second read. That last arm is the repair the
   *    whole provider is built on rather than a timer: notice the absence,
   *    re-read, and believe it only if a later answer (`updatedAt` moved) says
   *    the same thing. It is what stops a lost `call.ended` on a best-effort
   *    socket from leaving a full-screen call nobody is on.
   */
  const absence = useRef<{ id: string; at: number } | null>(null);
  useEffect(() => {
    const heldId = held?.callId;
    if (heldId === undefined) {
      absence.current = null;
      return;
    }
    if (call !== undefined) {
      if (String(call.id) !== heldId) hold(undefined);
      absence.current = null;
      return;
    }
    const seen = absence.current;
    if (seen === null || seen.id !== heldId) {
      absence.current = { id: heldId, at: active.updatedAt };
      refresh();
      return;
    }
    if (active.updatedAt > seen.at) {
      hold(undefined);
      absence.current = null;
    }
  }, [call, held, active.updatedAt, refresh, hold]);

  const value = useMemo<CallsApi>(() => {
    const outgoing = ringing && role === "caller";
    const connected = call?.state === "accepted";
    const owned = busRef.current?.id;
    return {
      /*
       * A DISMISSAL IS ABOUT A RING, and only about a ring.
       *
       * Another tab (or, on a shared browser, the other party's page) posts
       * `resolved` when it deals with an INCOMING call — accept, decline,
       * timeout. This line dropped the call for that id whatever state it was
       * in, so a dismissal that arrived after the call was accepted unmounted
       * a LIVE call: the stand caught the media session being torn down 9 ms
       * after "signal connected" (walker defect D441), which reads as a call that hangs up
       * the instant it connects.
       *
       * `ringing &&` is the same guard the `incoming` predicate above already
       * carries. Past the ring, what ends a call is the server saying so.
       *
       * The grant is the second half of that guard, and it is about a RACE
       * rather than a state: the accepting tab announces `resolved` and
       * re-reads, so a sibling's dismissal can land while this tab's cached
       * row still says `ringing`. A browser holding the grant for that call is
       * IN it, whatever a stale row says, and a ring nobody is on any more
       * cannot be dismissed out from under it.
       */
      call:
        ringing &&
        dismissed !== undefined &&
        dismissed === callId &&
        held?.callId !== callId
          ? undefined
          : call,
      role,
      peerId: call !== undefined ? otherPartyId(call, userId) : undefined,
      incoming,
      outgoing,
      connected,
      grant,
      heldElsewhere: elsewhereId !== undefined && elsewhereId === callId,
      ringsAloud: incoming && (ringOwner === undefined || ringOwner === owned),
      ringRemainingMs: remaining,
      loading: active.loading,
      error: active.error ?? actions.error,
      gate: actions.gate,
      place: async (args) => {
        const answer = await actions
          .place({
            callee_id: args.calleeId,
            ...(args.threadKey !== undefined ? { thread_key: args.threadKey } : {}),
            ...(args.media !== undefined ? { media: args.media } : {}),
          })
          .catch((error: unknown) => {
            recoverFromBusy(error);
            throw error;
          });
        hold({
          callId: String(answer.call.id),
          token: answer.token,
          url: answer.url,
        });
        return answer;
      },
      accept: async () => {
        if (callId === undefined) return;
        accepting.current = callId;
        try {
          const answer = await actions.accept(callId);
          hold({ callId, token: answer.token, url: answer.url });
          setElsewhereId(undefined);
        } catch (error) {
          recoverFromBusy(error);
          throw error;
        } finally {
          accepting.current = undefined;
        }
        announceResolved(callId);
      },
      decline: async () => {
        if (callId === undefined) return;
        await leave(callId, actions.decline);
      },
      hangup: async () => {
        if (callId === undefined) return;
        await leave(callId, actions.hangup);
      },
      remint: async () => {
        if (callId === undefined) return undefined;
        let next: CallGrant;
        try {
          next = await actions.remint(callId);
        } catch (error) {
          if (isCallStateConflict(error) || isJoinInterrupted(error)) {
            markEnded(callId);
          } else if (isCallHeldElsewhere(error)) {
            setElsewhereId(callId);
            hold(undefined);
          } else {
            throw error;
          }
          return undefined;
        }
        // A new credential for the same session: whether it was resumed stays.
        const resumed = heldRef.current?.resumed === true;
        hold({
          callId,
          token: next.token,
          url: next.url,
          ...(resumed ? { resumed } : {}),
        });
        return next;
      },
      markEnded,
      refresh,
    };
  }, [
    call,
    callId,
    dismissed,
    role,
    userId,
    incoming,
    ringing,
    grant,
    held,
    ringOwner,
    remaining,
    active.loading,
    active.error,
    actions,
    announceResolved,
    refresh,
    elsewhereId,
    hold,
    markEnded,
    recoverFromBusy,
    leave,
  ]);

  return <CallsContext.Provider value={value}>{children}</CallsContext.Provider>;
}

/**
 * A browser notification and a buzz while the page is HIDDEN.
 *
 * The in-browser twin of the server's push: a tab that is open but not looked
 * at has a socket and no eyes, and it is the case a person is in when they
 * switch away to check a listing.
 *
 * Permission is asked ONLY from inside the ring — which is a user-adjacent
 * moment and the closest thing to a gesture this path has — and never on load.
 * A `default` permission simply produces no notification: a prompt on page
 * load is the pattern every browser now buries, and asking there would spend
 * the one prompt a site gets on a moment the person has no context for.
 */
function useNotifyWhenHidden(
  active: boolean,
  callId: string | undefined,
  title: string
): void {
  const shownFor = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!active || callId === undefined) return undefined;
    if (shownFor.current === callId) return undefined;
    shownFor.current = callId;

    const doc = (globalThis as { document?: Document }).document;
    if (doc?.visibilityState !== "hidden") return undefined;

    const nav = (globalThis as { navigator?: Navigator }).navigator;
    try {
      // A short double-buzz: long enough to feel, short enough not to be a
      // toy. Silently absent on desktop and on iOS, which is why it is not
      // guarded by a capability check that would only restate the try.
      nav?.vibrate?.([200, 100, 200]);
    } catch {
      /* a policy-blocked vibrate is not worth a broken ring */
    }

    const N = (globalThis as { Notification?: typeof Notification }).Notification;
    if (typeof N !== "function") return undefined;
    let live: Notification | undefined;
    const show = (): void => {
      try {
        // The title is resolved through the i18n engine by the caller — this
        // package renders no literal string, and a notification is a string a
        // person reads on a lock screen in their own language.
        live = new N(title, { tag: `stapel-call-${callId}`, silent: false });
      } catch {
        /* some engines throw for a non-persistent notification */
      }
    };
    if (N.permission === "granted") show();
    else if (N.permission === "default") void N.requestPermission().then((p) => {
      if (p === "granted") show();
    });
    return () => {
      live?.close();
    };
  }, [active, callId, title]);
}
