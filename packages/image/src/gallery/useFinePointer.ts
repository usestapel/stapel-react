import { useEffect, useState } from "react";
import { SCRUB_MEDIA } from "./rules.js";

/**
 * {@link hasFinePointer}, as state.
 *
 * It opens `false` and settles in an effect: a server render has no
 * `matchMedia`, and a first client render that disagreed with it would be a
 * hydration mismatch. Nothing is drawn differently either way.
 */
export function useFinePointer(): boolean {
  const [fine, setFine] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    let query: MediaQueryList;
    try {
      query = window.matchMedia(SCRUB_MEDIA);
    } catch {
      return;
    }
    setFine(query.matches);
    const onChange = (event: MediaQueryListEvent): void => {
      setFine(event.matches);
    };
    // Safari < 14 has only `addListener`; the flag then keeps its first answer.
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", onChange);
      return () => {
        query.removeEventListener("change", onChange);
      };
    }
    return;
  }, []);
  return fine;
}
