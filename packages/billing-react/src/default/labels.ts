/**
 * The skin's labels: the neutral tables live in `../model/labels.ts` (root
 * export); this adds the one antd-specific mapping.
 */
import type { StatusTone } from "../model/labels.js";

export {
  debtReasonKey,
  subscriptionStatusKey,
  subscriptionStatusTone,
  titleCaseSlug,
  transactionTypeKey,
} from "../model/labels.js";
export type { StatusTone } from "../model/labels.js";

/**
 * A {@link StatusTone} as antd's `<Tag color>`.
 *
 * antd's presets are semantic names, not hexes — the palette behind them is
 * the theme's, so this stays inside the no-hardcoded-colour rule while
 * keeping the mapping in ONE place instead of at every tag.
 */
export function tagColorForTone(tone: StatusTone): string | undefined {
  if (tone === "neutral") return undefined;
  return tone;
}
