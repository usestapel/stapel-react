import { useCallback, useEffect, useRef, useState } from "react";
import { safeNextPath } from "../api/urls.js";
import { useSignInNotices } from "./ContactReleasedNotice.js";
import { useAuthSessionState } from "../model/context.js";
import { signedInUser } from "../model/session.js";

export interface AfterSignIn {
  /**
   * What to draw instead of the form: `"notice"` until the notices of the
   * sign-in are dismissed, `"left"` after; `null` for every other sign-in.
   */
  readonly view: "notice" | "left" | null;
  /** Leave the same way for a person who goes on as the account signed in here. */
  leave(): void;
  /** The person goes elsewhere: the leave that is due does not follow. */
  stay(): void;
}

/**
 * Leave the sign-in page once a sign-in lands on it.
 *
 * Fires on the TRANSITION to a non-guest `authenticated` session, not on
 * mount: a signed-in person who opens `/login` on purpose is not bounced,
 * and a guest session (`is_anonymous`) is not a sign-in.
 *
 * A sign-in that comes with a notice `<ContactReleasedNotice/>` draws leaves only
 * once it is dismissed.
 */
export function useAfterSignIn(
  onAuthenticated: (() => void) | undefined,
  afterSignInHref: string | undefined
): AfterSignIn {
  const signedIn = signedInUser(useAuthSessionState()) !== null;
  const { visible: held } = useSignInNotices();
  const before = useRef(signedIn);
  const due = useRef(false);
  const [asked, setAsked] = useState(0);
  // Together with a session change this makes one leave: `due` is spent once.
  const leave = useCallback(() => {
    due.current = true;
    setAsked((n) => n + 1);
  }, []);
  const stay = useCallback(() => {
    due.current = false;
  }, []);
  useEffect(() => {
    const was = before.current;
    before.current = signedIn;
    if (was !== signedIn) due.current = signedIn;
    if (!due.current || held) return;
    due.current = false;
    if (onAuthenticated !== undefined) {
      onAuthenticated();
      return;
    }
    if (typeof window === "undefined") return;
    const next = safeNextPath(new URLSearchParams(window.location.search).get("next"));
    window.location.assign(next ?? afterSignInHref ?? "/");
  }, [signedIn, held, asked, onAuthenticated, afterSignInHref]);

  const [arrived, setArrived] = useState(!signedIn);
  const [waited, setWaited] = useState(false);
  if (!signedIn && !arrived) setArrived(true);
  if (!signedIn && waited) setWaited(false);
  if (signedIn && arrived && held && !waited) setWaited(true);
  if (!signedIn || !waited) return { view: null, leave, stay };
  return { view: held ? "notice" : "left", leave, stay };
}
