/**
 * The country a phone field starts in: the project's setting, else the
 * opted-in IP lookup (`usePhoneCountryDefault`), else the browser locale's
 * region, else none. No phone library here, so any entry may import it; only
 * the options type is part of the root one.
 */
import { useSyncExternalStore } from "react";
import { useAuthRuntime } from "./context.js";
import { usePhoneCountryDefault } from "./usePhoneCountryDefault.js";
import type { UsePhoneCountryDefaultOptions } from "./usePhoneCountryDefault.js";

/** Phone settings of a deployment, given to `createAuthRuntime({ phone })`. */
export interface AuthPhoneOptions {
  /** ISO 3166-1 alpha-2 country national numbers are read in, e.g. `"DE"`. */
  readonly defaultCountry?: string;
  /** Ask the host's IP→country endpoint when no `defaultCountry` is set. */
  readonly lookup?: UsePhoneCountryDefaultOptions;
  /**
   * Show the country of the typed prefix as a flag in front of the field, a
   * globe while no calling code matches. Off unless `true`.
   */
  readonly flag?: boolean;
}

/**
 * The region of the visitor's first language. A bare first language takes the
 * region of a later entry of the SAME language only: `["ru", "en-US"]` says
 * nothing about the United States.
 */
export function browserRegion(): string | null {
  if (typeof navigator === "undefined") return null;
  const listed = navigator.languages.length > 0 ? navigator.languages : [navigator.language];
  const [first = ""] = listed;
  const language = first.split("-")[0]?.toLowerCase();
  for (const tag of listed) {
    const parts = tag.split("-");
    if (parts[0]?.toLowerCase() !== language) continue;
    const region = parts.slice(1).find((part) => /^[a-z]{2}$/i.test(part));
    if (region !== undefined) return region.toUpperCase();
  }
  return null;
}

const NO_LOOKUP: UsePhoneCountryDefaultOptions = {};
const onLanguageChange = (notify: () => void): (() => void) => {
  window.addEventListener("languagechange", notify);
  return () => window.removeEventListener("languagechange", notify);
};
const none = (): null => null;

/** ISO 3166-1 alpha-2 code, or `null` when nothing names a country. */
export function usePhoneCountry(): string | null {
  const { phone } = useAuthRuntime();
  const explicit = phone?.defaultCountry;
  const lookup = usePhoneCountryDefault(
    explicit === undefined ? (phone?.lookup ?? NO_LOOKUP) : NO_LOOKUP
  );
  // The server render has no locale to read, so hydration starts at none.
  const region = useSyncExternalStore(onLanguageChange, browserRegion, none);
  return explicit?.toUpperCase() ?? lookup.countryCode ?? region;
}
