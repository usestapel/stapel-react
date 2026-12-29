import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFlowMachine, useFlow } from "@stapel/core";
import { safeNextPath } from "../api/urls.js";
import { useSignInNotices } from "./ContactReleasedNotice.js";
import type { ContactToConfirm } from "../model/contactToConfirm.js";
import { useAuthAnalytics, useAuthSessionState } from "../model/context.js";
import { signedInUser } from "../model/session.js";
import { signUpStep } from "../model/signUpStep.js";

/** What the person is asked between a sign-in and leaving the page. */
type AfterSignInState =
  | { readonly step: "none" }
  | { readonly step: "confirmContact"; readonly contact: ContactToConfirm; readonly userId: string }
  | { readonly step: "contactConfirmed" }
  | { readonly step: "contactSkipped" };

/** What to draw instead of the form. */
export type AfterSignInView =
  | { readonly step: "confirmContact"; readonly contact: ContactToConfirm }
  /** The notices of the sign-in, until they are dismissed. */
  | { readonly step: "notice" }
  /** Nothing is left to do here; `confirmed` is `false` after a skipped contact. */
  | { readonly step: "left"; readonly confirmed: boolean };

export interface AfterSignIn {
  /** `null` for a sign-in with nothing to say or ask. */
  readonly view: AfterSignInView | null;
  /** Leave the same way for a person who goes on as the account signed in here. */
  leave(): void;
  /** The person goes elsewhere: the leave that is due does not follow. */
  stay(): void;
  /** Ask for the code to this contact before leaving. Call it before the session is adopted. */
  confirmContact(contact: ContactToConfirm, userId: string): void;
  /** That step is over. */
  contactDone(confirmed: boolean): void;
}

/** Only the path of the page: its query may carry an invitation. */
const markFor = (userId: string): string => `${userId} ${window.location.pathname}`;

/**
 * Leave the sign-in page once a sign-in lands on it.
 *
 * Fires on the TRANSITION to a non-guest `authenticated` session, not on
 * mount: a signed-in person who opens `/login` on purpose is not bounced,
 * and a guest session (`is_anonymous`) is not a sign-in. The one exception is a
 * reload while a contact was being confirmed.
 *
 * Between the two the panel draws, one after another, the contact to confirm and
 * the notices of `<ContactReleasedNotice/>`; it leaves after the last.
 */
export function useAfterSignIn(
  onAuthenticated: (() => void) | undefined,
  afterSignInHref: string | undefined
): AfterSignIn {
  const analytics = useAuthAnalytics();
  const user = signedInUser(useAuthSessionState());
  const signedIn = user !== null;
  const userId = user?.id;
  const { visible: held } = useSignInNotices();
  const flow = useMemo(
    () =>
      createFlowMachine<AfterSignInState>({
        id: "auth.after_sign_in",
        initial: { step: "none" },
        analytics,
      }),
    [analytics]
  );
  const asking = useFlow(flow);
  const before = useRef(userId);
  const due = useRef(false);
  const [asked, setAsked] = useState(0);
  // The page load before this one; `null` once this one has left.
  const reloaded = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    void signUpStep.read().then((stored) => {
      if (stored === undefined || reloaded.current === null) return;
      reloaded.current = stored;
      setAsked((n) => n + 1);
    });
  }, []);
  // Together with a session change this makes one leave: `due` is spent once.
  const leave = useCallback(() => {
    due.current = true;
    setAsked((n) => n + 1);
  }, []);
  const stay = useCallback(() => {
    due.current = false;
  }, []);
  const confirmContact = useCallback(
    (contact: ContactToConfirm, id: string) => {
      // Also for an account that takes the place of another one.
      due.current = true;
      void signUpStep.keep(markFor(id));
      flow.to({ step: "confirmContact", contact, userId: id });
    },
    [flow]
  );
  const contactDone = useCallback(
    (confirmed: boolean) => {
      if (flow.getState().step !== "confirmContact") return;
      void signUpStep.forget();
      flow.to({ step: confirmed ? "contactConfirmed" : "contactSkipped" });
    },
    [flow]
  );
  useEffect(() => {
    const was = before.current;
    before.current = userId;
    if ((was !== undefined) !== signedIn) due.current = signedIn;
    if (!signedIn && was !== undefined && flow.getState().step !== "none") flow.to({ step: "none" });
    const now = flow.getState();
    if (now.step === "confirmContact") {
      if (!signedIn || was !== now.userId || userId === was) return;
      // Another account in place of the one that was asked.
      flow.to({ step: "contactSkipped" });
    }
    if (userId !== undefined && reloaded.current === markFor(userId)) due.current = true;
    if (!due.current || held) return;
    due.current = false;
    reloaded.current = null;
    void signUpStep.forget();
    if (onAuthenticated !== undefined) {
      onAuthenticated();
      return;
    }
    if (typeof window === "undefined") return;
    const next = safeNextPath(new URLSearchParams(window.location.search).get("next"));
    window.location.assign(next ?? afterSignInHref ?? "/");
  }, [signedIn, userId, held, asked, asking, flow, onAuthenticated, afterSignInHref]);

  const [arrived, setArrived] = useState(!signedIn);
  const [waited, setWaited] = useState(false);
  if (!signedIn && !arrived) setArrived(true);
  if (!signedIn && waited) setWaited(false);
  if (signedIn && !waited && (asking.step !== "none" || (arrived && held))) setWaited(true);
  return {
    view:
      !signedIn || !waited
        ? null
        : asking.step === "confirmContact"
          ? asking
          : held
            ? { step: "notice" }
            : { step: "left", confirmed: asking.step !== "contactSkipped" },
    leave,
    stay,
    confirmContact,
    contactDone,
  };
}
