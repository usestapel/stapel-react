/** `process.env.NODE_ENV`, read through globalThis so no @types/node is needed. */
export function nodeEnv(): string | undefined {
  // Bundlers (Vite/webpack) statically replace `process.env.NODE_ENV`, so the
  // checks built on this dead-code-eliminate in production builds.
  const env = (
    globalThis as {
      process?: { env?: Record<string, string | undefined> };
    }
  ).process?.env;
  return env?.["NODE_ENV"];
}

/** Whether dev-only diagnostics run — off in production bundles. */
export function devEnabled(): boolean {
  return nodeEnv() !== "production";
}

/** False only when the browser knows it is offline. */
export function online(): boolean {
  return (globalThis.navigator as { onLine?: boolean } | undefined)?.onLine !== false;
}
