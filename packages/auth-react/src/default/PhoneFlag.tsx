/** The box in front of the phone field: the country's flag, a globe while there is none. */
import type { CSSProperties, ReactElement, ReactNode } from "react";
import type { PhoneCountry } from "@stapel/core/phone";
import { loadedFlagEmoji } from "../model/usePrefixCountry.js";

/**
 * The host's own images, by ISO 3166-1 alpha-2 code; `globe` replaces the one
 * shown while no country is known. A code left out keeps its emoji.
 */
export type PhoneFlagOverrides = Readonly<Record<string, ReactNode>>;

/** One size for a flag and the globe, so the digits never move. */
const BOX: CSSProperties = {
  display: "inline-flex",
  flex: "none",
  justifyContent: "center",
  alignItems: "center",
  width: "1.5em",
  height: "1em",
  lineHeight: 1,
};

const GLOBE: ReactElement = (
  <svg viewBox="0 0 16 16" width="1em" height="1em" fill="none" stroke="currentColor" aria-hidden="true">
    <circle cx="8" cy="8" r="6.5" />
    <ellipse cx="8" cy="8" rx="3" ry="6.5" />
    <path d="M1.5 8h13" />
  </svg>
);

export function PhoneFlag(props: {
  readonly country: PhoneCountry | null;
  /** The country's name; the ISO code where there is none. */
  readonly label: string | null;
  readonly overrides?: PhoneFlagOverrides | undefined;
}): ReactElement {
  const { country, label, overrides } = props;
  const key = country?.iso2 ?? "globe";
  const drawn = overrides?.[key] ?? (country === null ? GLOBE : loadedFlagEmoji(country.iso2));
  return (
    <span
      data-phone-flag={key}
      style={BOX}
      {...(country === null ? { "aria-hidden": true } : { role: "img", "aria-label": label ?? country.iso2 })}
    >
      {drawn}
    </span>
  );
}
