import { useCallback } from "react";
import { useOptionalI18n } from "@stapel/core";
import type { I18nDictionary } from "@stapel/core";
import { permissionsI18nBundleEn } from "../i18n/keys.js";
import { GENERIC_COPY_ID, promptTextKeys } from "../model/scenario.js";
import type { PermissionScenario, PromptStep, StepTexts } from "../model/scenario.js";

/** One step's copy, resolved. */
export interface PromptCopy {
  readonly title: string;
  readonly rationale: string;
  readonly primary: string;
  readonly secondary: string;
}

type Part = keyof StepTexts;

/**
 * The key candidates of `part` of `step` for `scenario`, in resolution order:
 * the scenario's key, its kind's, then the generic one. The destructive step
 * says the same thing as the soft one, so its title and rationale fall back
 * to the soft step's before the generic copy.
 */
export function promptCopyKeys(scenario: PermissionScenario, step: PromptStep, part: Part): readonly string[] {
  const kind = promptTextKeys(scenario.kind);
  const generic = promptTextKeys(GENERIC_COPY_ID);
  const keys = [scenario.texts[step][part], kind[step][part]];
  if (step === "denied_destructive" && (part === "title" || part === "rationale")) {
    keys.push(scenario.texts.denied_soft[part], kind.denied_soft[part]);
  }
  keys.push(generic[step][part]);
  return keys;
}

const extraFloor: Record<string, string> = {};

/**
 * Adds English floor copy for an app or package kind (`@stapel/pwa` adds
 * `stapel.permissions.pwa.install.*`), so its prompt reads in words even
 * outside an `<I18nProvider>`. The host's bundle still wins.
 */
export function registerPermissionsFloor(bundle: I18nDictionary): void {
  Object.assign(extraFloor, bundle);
}

/** A translator over the host's bundle first, then this package's English floor. */
export function usePermissionsT(): (key: string) => string | undefined {
  const i18n = useOptionalI18n();
  return useCallback(
    (key: string): string | undefined => i18n?.getBundle()[key] ?? permissionsI18nBundleEn[key] ?? extraFloor[key],
    [i18n]
  );
}

/**
 * The copy of `step` for `scenario`: each part is the first key of
 * {@link promptCopyKeys} the host's i18n or this package's floor knows.
 * Never a raw key for a predefined part: the generic copy always resolves.
 */
export function usePromptCopy(scenario: PermissionScenario, step: PromptStep): PromptCopy {
  const t = usePermissionsT();
  const resolve = (part: Part): string => {
    const keys = promptCopyKeys(scenario, step, part);
    for (const key of keys) {
      const text = t(key);
      if (text !== undefined) return text;
    }
    return keys[0] ?? "";
  };
  return {
    title: resolve("title"),
    rationale: resolve("rationale"),
    primary: resolve("primary"),
    secondary: resolve("secondary"),
  };
}
