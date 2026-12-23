/** What a section's own page is called among the section's pages. */
import type { TranslateFn } from "@stapel/core";
import type { ResolvedNavEntry } from "../headless/resolveNav.js";
import { SHELL_I18N_KEYS } from "../i18n/keys.js";

/** "Overview", or the section's own label in a locale without that key: `t`
 * answers a missing key with the key, and a host may ship its own pack. */
export function ownPageLabel(section: ResolvedNavEntry, t: TranslateFn): string {
  const label = t(SHELL_I18N_KEYS.sectionOverview);
  return label === SHELL_I18N_KEYS.sectionOverview ? t(section.labelKey) : label;
}
