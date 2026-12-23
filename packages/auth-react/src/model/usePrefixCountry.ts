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

/** Calls `notify` once the rules have arrived; the first caller loads them. */
export function subscribeRules(notify: () => void): () => void {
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

/** What the field knows about the number it shows. */
export interface PrefixReading {
  /** The digits shown, without the `+`. */
  readonly digits: string;
  /** The field's default country: settles a shared code the digits have not. */
  readonly country: string | null;
  /** The country the phone library reads in the digits, `null` while it reads none. */
  readonly named: string | null;
  /**
   * What was entered without a `+` and is not yet a number, so `digits` open
   * with a dial code the field supplied, not one the person wrote.
   */
  readonly bare: { readonly entered: string; readonly country: string } | null;
}

function prefixCountry({ phoneCountry }: Rules, reading: PrefixReading): PhoneCountry | null {
  const { digits, country, named, bare } = reading;
  if (bare !== null) {
    // After `00` the person is writing an international number.
    if (bare.entered.startsWith("00")) return phoneCountry(bare.entered, { prefer: country ?? undefined });
    const own = phoneCountry(`+${digits}`, { prefer: bare.country });
    return own === null ? null : { iso2: bare.country, callingCode: own.callingCode };
  }
  const found = phoneCountry(`+${digits}`, { prefer: country ?? undefined });
  return named === null || found === null ? found : { iso2: named, callingCode: found.callingCode };
}

/**
 * The library's country once it has read one from the number, else the
 * prefix's by the table; the default country while national digits are being
 * entered. `undefined` while the deployment has not turned the flag on, `null`
 * while no calling code matches or the rules are still on their way.
 */
export function usePrefixCountry(reading: PrefixReading): PhoneCountry | null | undefined {
  // Read without `useAuthRuntime`: a phone field also works with no provider.
  const on = useContext(AuthRuntimeContext)?.phone?.flag === true;
  const loaded = useSyncExternalStore(on ? subscribeRules : never, on ? current : none, none);
  if (!on) return undefined;
  return loaded === null ? null : prefixCountry(loaded, reading);
}

/** Emoji of a country {@link usePrefixCountry} has named. */
export function loadedFlagEmoji(iso2: string): string {
  return rules?.flagEmoji(iso2) ?? "";
}
