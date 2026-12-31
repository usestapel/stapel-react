/** The capabilities as a hook: one query for every widget, whatever the host does to its client. */
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { QueryObserver, notifyManager, useIsRestoring, useQueryClient } from "@tanstack/react-query";
import type { QueryObserverOptions, UseQueryResult } from "@tanstack/react-query";
import type { StapelApiError } from "@stapel/core";
import type { Capabilities } from "../api/types.js";
import { capabilitiesEntry, capabilitiesPause, capabilitiesQuery, keepReading } from "./capabilities.js";
import { useAuthRuntime } from "./context.js";
import { authQueryKeys } from "./queryKeys.js";

/** What a host may set for all its queries and must not change this one. */
const OWN_RULES = {
  // A failed read is a state of the form, not of the page around it.
  throwOnError: false,
  suspense: false,
  // Nothing stands in for the answer, or for a part of it.
  select: undefined as unknown as (document: Capabilities) => Capabilities,
  placeholderData: () => undefined,
  notifyOnChangeProps: undefined,
  // A failed read is repeated in one place, not by each widget that mounts.
  retryOnMount: false,
  refetchOnMount: true,
  refetchOnWindowFocus: true,
  refetchOnReconnect: true,
  refetchInterval: false,
} as const;

/**
 * The library's `useQuery` keeps the client it was mounted with. This one goes
 * over to the client its host puts in place, without a new mount: a form under
 * it keeps what was typed. No suspense and no thrown errors, see `OWN_RULES`.
 */
function useQuery(
  options: QueryObserverOptions<Capabilities, StapelApiError>
): UseQueryResult<Capabilities, StapelApiError> {
  const client = useQueryClient();
  const restoring = useIsRestoring();
  const current = client.defaultQueryOptions(options);
  // The first frame says already that the read has started.
  current._optimisticResults = restoring ? "isRestoring" : "optimistic";
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the effect below brings later options
  const observer = useMemo(() => new QueryObserver(client, current), [client]);
  const result = observer.getOptimisticResult(current);
  const latest = (): object => observer.getCurrentResult();
  useSyncExternalStore(
    useCallback(
      (changed: () => void) => {
        if (restoring) return () => undefined;
        const stop = observer.subscribe(notifyManager.batchCalls(changed));
        // What changed between the render and here.
        observer.updateResult();
        return stop;
      },
      [observer, restoring]
    ),
    latest,
    latest
  );
  useEffect(() => observer.setOptions(current), [observer, current]);
  return observer.trackResult(result);
}

/**
 * Login-method feature matrix (auth-sa.md §"capabilities"). `data` is absent
 * until the server has answered; nothing stands in for it. All callers share one
 * request, which `<AuthProvider>` starts. While a caller is mounted and enabled,
 * a failed read is repeated with a growing pause, when the network returns and
 * when the tab is looked at; `useCapabilitiesGate` says what to draw meanwhile.
 * A host that clears its cache, or replaces its client, takes neither the answer
 * nor the request away.
 */
export function useCapabilities(
  enabled = true
): UseQueryResult<Capabilities, StapelApiError> {
  const runtime = useAuthRuntime();
  const { api } = runtime;
  const queryClient = useQueryClient();
  useEffect(
    () => (enabled ? keepReading(queryClient, runtime) : undefined),
    [enabled, queryClient, runtime]
  );
  const result = useQuery({
    // The key and the call are spelled here for the manifest, which reads them from this hook.
    ...capabilitiesQuery(queryClient, runtime, (signal) => api.capabilities({ signal })),
    ...OWN_RULES,
    queryKey: authQueryKeys.capabilities(),
    // Nor does a new cache entry start a read of its own in the pause after a failed one.
    enabled: () => enabled && capabilitiesPause(api) === 0,
  });
  // An observer keeps to the entry it has: render again when the host removed it.
  const watch = useCallback(
    (changed: () => void) => queryClient.getQueryCache().subscribe(notifyManager.batchCalls(changed)),
    [queryClient]
  );
  const entry = (): object | undefined => capabilitiesEntry(queryClient);
  useSyncExternalStore(watch, entry, entry);
  return result;
}
