import { useEffect, useRef, useState } from "react";
import { safeNextPath } from "../api/urls.js";
import { useContactReleasedNotice } from "../model/contactNotices.js";
import { useAuthSessionState } from "../model/context.js";

/**
 * Leave the sign-in page once a sign-in lands on it.
 *
 * Fires on the TRANSITION to a non-guest `authenticated` session, not on
 * mount: a signed-in person who opens `/login` on purpose is not bounced,
 * and a guest session (`is_anonymous`) is not a sign-in.
 *
 * A sign-in that comes with the released-contact notice leaves only once the
 * notice is dismissed. Returns what to draw instead of the form: `"notice"`
 * until then, `"left"` after; `null` for every other sign-in.
 */
export function useAfterSignIn(
  onAuthenticated: (() => void) | undefined,
  afterSignInHref: string | undefined
): "notice" | "left" | null {
  const state = useAuthSessionState();
  const signedIn = state.status === "authenticated" && state.user?.is_anonymous !== true;
  const held = useContactReleasedNotice().visible;
  const before = useRef(signedIn);
  const due = useRef(false);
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
  }, [signedIn, held, onAuthenticated, afterSignInHref]);

  const [arrived, setArrived] = useState(!signedIn);
  const [waited, setWaited] = useState(false);
  if (!signedIn && !arrived) setArrived(true);
  if (!signedIn && waited) setWaited(false);
  if (signedIn && arrived && held && !waited) setWaited(true);
  if (!signedIn || !waited) return null;
  return held ? "notice" : "left";
}
