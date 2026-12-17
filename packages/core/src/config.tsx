import { createContext, useContext } from "react";
import type { ReactElement, ReactNode } from "react";
import type { StapelClient } from "./client.js";
import { AnalyticsContext } from "./analytics/context.js";
import { TestIdsContext } from "./analytics/testIds.js";
import type { Analytics } from "./analytics/types.js";

/**
 * App-level Stapel configuration. `clients` allows per-module client
 * overrides — the client-injection fork-resolution seam of
 * frontend-standard §7.2: a divergent backend gets its own generated client
 * injected into the same package machines.
 */
export interface StapelConfig {
  /** Default API client used by all `@stapel/<module>-react` packages. */
  readonly client: StapelClient;
  /** Per-module overrides, keyed by module name (e.g. `"auth"`). */
  readonly clients?: Readonly<Record<string, StapelClient>>;
}

const StapelConfigContext = createContext<StapelConfig | null>(null);

export function StapelConfigProvider(props: {
  config: StapelConfig;
  /**
   * Optional analytics facade (analytics-standard §2); when provided,
   * `useAnalytics()` works anywhere below. Omitting it keeps the previous
   * behaviour.
   */
  analytics?: Analytics;
  /**
   * Emit `data-testid` from the interaction seam below. Omitted: inherit the
   * enclosing value (false at the root). Hosts pass a build-time flag, e.g.
   * `testIds={import.meta.env.VITE_STAPEL_TEST_IDS === "1"}`.
   */
  testIds?: boolean;
  children: ReactNode;
}): ReactElement {
  const inner = (
    <AnalyticsContext.Provider value={props.analytics ?? null}>
      {props.children}
    </AnalyticsContext.Provider>
  );
  return (
    <StapelConfigContext.Provider value={props.config}>
      {props.testIds === undefined ? (
        inner
      ) : (
        <TestIdsContext.Provider value={props.testIds}>{inner}</TestIdsContext.Provider>
      )}
    </StapelConfigContext.Provider>
  );
}

export function useStapelConfig(): StapelConfig {
  const config = useContext(StapelConfigContext);
  if (config === null) {
    throw new Error(
      "useStapelConfig must be used within a <StapelConfigProvider>"
    );
  }
  return config;
}

/**
 * Resolve the API client for a module: the per-module override when
 * configured, otherwise the default client.
 */
export function useStapelClient(module?: string): StapelClient {
  const config = useStapelConfig();
  if (module !== undefined) {
    const override = config.clients?.[module];
    if (override) return override;
  }
  return config.client;
}
