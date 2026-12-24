import type { ReactElement } from "react";
import { cssVar } from "@stapel/tokens";

/** Two blank cards under a magnifier: the picture over an empty result. It has
 * no name of its own; `<EmptyState>` hides its icon and says the sentence. */
export function EmptyArt(): ReactElement {
  return (
    <svg
      width="136"
      height="96"
      viewBox="0 0 136 96"
      fill="none"
      stroke={cssVar("text-muted")}
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <g opacity=".45">
        <rect x="8" y="12" width="50" height="66" rx="8" />
        <path d="M18 56h30M18 66h18M8 44h50" />
        <rect x="78" y="12" width="50" height="66" rx="8" />
        <path d="M88 56h30M88 66h18M78 44h50" />
      </g>
      <circle cx="66" cy="44" r="25" fill={cssVar("surface")} />
      <path d="M58 36l16 16M74 36L58 52" />
      <path d="M85 63l19 19" stroke={cssVar("brand")} strokeWidth="7" />
    </svg>
  );
}
