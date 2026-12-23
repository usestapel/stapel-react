/**
 * The country the phone field's prefix names, for deployments that turned
 * `phone.flag` on. The rules and their table are `@stapel/core/phone`, loaded
 * on first use so a deployment without the flag never downloads them.
 */
import { useContext, useSyncExternalStore } from "react";
import type * as PhoneRules from "@stapel/core/phone";
import type { PhoneCountry } from "@stapel/core/phone";
import { AuthRuntimeContext } from "./context.js";

type Rules = typeof PhoneRules;

let rules: Rules | null = null;
let loading = false;
const waiting = new Set<() => void>();

function subscribe(notify: () => void): () => void {
  waiting.add(notify);
  if (rules === null && !loading) {
    loading = true;
    import("@stapel/core/phone").then(
      (loaded) => {
        rules = loaded;
        waiting.forEach((each) => each());
      },
      // A chunk that did not arrive leaves the globe; the next field asks again.
      () => {
        loading = false;
      }
    );
  }
  return () => {
    waiting.delete(notify);
  };
}

const never = (): (() => void) => () => {};
const current = (): Rules | null => rules;
const none = (): null => null;

/**
 * `prefer` settles a shared calling code the digits have not.
 * `undefined` while the deployment has not turned the flag on; `null` while no
 * calling code matches, or the rules are still on their way.
 */
export function usePrefixCountry(input: string, prefer: string | null): PhoneCountry | null | undefined {
  // Read without `useAuthRuntime`: a phone field also works with no provider.
  const on = useContext(AuthRuntimeContext)?.phone?.flag === true;
  const loaded = useSyncExternalStore(on ? subscribe : never, on ? current : none, none);
  return on ? (loaded?.phoneCountry(input, { prefer: prefer ?? undefined }) ?? null) : undefined;
}

/** Emoji of a country {@link usePrefixCountry} has named. */
export function loadedFlagEmoji(iso2: string): string {
  return rules?.flagEmoji(iso2) ?? "";
}
