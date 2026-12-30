/**
 * Doors somebody is at work behind: a card that was started in is not taken
 * away by a later read of the capabilities (`useAuthDoor`), wherever the page
 * asks for its door.
 */
import { useEffect, useSyncExternalStore } from "react";
import type { AuthApi } from "../api/authApi.js";
import { useAuthApi } from "./context.js";
import type { AuthDoor } from "./doors.js";

interface Holds {
  readonly count: Map<AuthDoor, number>;
  readonly listeners: Set<() => void>;
}
const holds = new WeakMap<AuthApi, Holds>();

function holdsOf(api: AuthApi): Holds {
  let of = holds.get(api);
  if (of === undefined) {
    of = { count: new Map(), listeners: new Set() };
    holds.set(api, of);
  }
  return of;
}

/** Keep `door` open while `started`: from the first thing done in the card until it is done with or unmounted. */
export function useDoorHold(door: AuthDoor, started: boolean): void {
  const api = useAuthApi();
  useEffect(() => {
    if (!started) return;
    const { count, listeners } = holdsOf(api);
    const add = (by: number): void => {
      count.set(door, (count.get(door) ?? 0) + by);
      for (const listener of listeners) listener();
    };
    add(1);
    return () => add(-1);
  }, [api, door, started]);
}

/** Is anybody at work behind this door? */
export function useDoorHeld(door: AuthDoor): boolean {
  const { count, listeners } = holdsOf(useAuthApi());
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => (count.get(door) ?? 0) > 0,
    () => false
  );
}
