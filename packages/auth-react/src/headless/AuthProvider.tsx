import { useContext, useEffect } from "react";
import type { ReactElement, ReactNode } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { readCapabilities } from "../model/capabilities.js";
import { AuthRuntimeContext } from "../model/context.js";
import type { AuthRuntime } from "../model/runtime.js";

/**
 * Provides the wired {@link AuthRuntime} to every auth hook and headless
 * component below it, restores any persisted session once on mount, and reads
 * what the server offers, so that a sign-in form opened later has it already
 * (`createAuthRuntime({ capabilities })`). Bring your own visual shell — this
 * component renders nothing of its own.
 *
 * ```tsx
 * const runtime = createAuthRuntime({ baseUrl: "/auth/api", storage });
 * // give runtime.client to core's <StapelConfigProvider config={{ client }}>
 * <AuthProvider runtime={runtime}>{app}</AuthProvider>
 * ```
 */
export function AuthProvider(props: {
  runtime: AuthRuntime;
  children: ReactNode;
}): ReactElement {
  const { runtime } = props;
  useEffect(() => {
    void runtime.session.restore();
  }, [runtime]);
  // Absent, nothing below can read them either.
  const queryClient = useContext(QueryClientContext);
  const early = runtime.capabilities?.read !== "demand";
  useEffect(() => {
    if (queryClient && early) void readCapabilities(queryClient, runtime);
  }, [queryClient, runtime, early]);
  return (
    <AuthRuntimeContext.Provider value={runtime}>
      {props.children}
    </AuthRuntimeContext.Provider>
  );
}
