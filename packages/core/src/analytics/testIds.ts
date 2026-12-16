import { createContext, useContext } from "react";
import type { Context } from "react";

/**
 * Whether the interaction seam emits `data-testid` (`useInteraction()` in
 * `@stapel/analytics`). Default false: a production build carries no test ids,
 * and a forgotten switch fails tests loudly instead of leaking ids quietly.
 * Provided by `<StapelProvider testIds>` / `<StapelConfigProvider testIds>`.
 */
export const TestIdsContext: Context<boolean> = createContext(false);

/** True when the nearest provider switched test ids on. */
export function useTestIds(): boolean {
  return useContext(TestIdsContext);
}
