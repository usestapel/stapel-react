import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore } from "react";
import type { ReactElement, ReactNode } from "react";
import { browserPermissionPlatform } from "../browser/platform.js";
import type { BrowserKindHandler } from "../browser/platform.js";
import { createPermissions } from "../model/controller.js";
import type { PermissionOutcome, PermissionPrompt, Permissions, PromptHostTarget } from "../model/controller.js";
import type { PermissionKind } from "../model/kinds.js";
import type { PermissionScenario } from "../model/scenario.js";
import { repositoryPromptStore } from "../model/state.js";
import type { PermissionStatus } from "../model/status.js";

const PermissionsContext = createContext<Permissions | null>(null);

let fallback: Permissions | null = null;

/**
 * The controller a component gets with no `PermissionsProvider` above it: the
 * browser platform over core's app-scoped repository, created once. It exists
 * so a pair's ask (chat's notification line) keeps working in a host that
 * never mounted the provider; a host that wants one controller for every
 * prompt mounts the provider.
 */
export function defaultPermissions(): Permissions {
  fallback ??= createPermissions({ platform: browserPermissionPlatform(), store: repositoryPromptStore() });
  return fallback;
}

/** Props of {@link PermissionsProvider}. */
export interface PermissionsProviderProps {
  /** The controller; default: {@link defaultPermissions}. Tests pass their own. */
  readonly permissions?: Permissions;
  readonly children?: ReactNode;
}

/** Puts one controller in context for every prompt below it. */
export function PermissionsProvider(props: PermissionsProviderProps): ReactElement {
  const [own] = useState(() => props.permissions ?? defaultPermissions());
  return <PermissionsContext.Provider value={props.permissions ?? own}>{props.children}</PermissionsContext.Provider>;
}

/** The controller in context, or {@link defaultPermissions}. */
export function usePermissions(): Permissions {
  return useContext(PermissionsContext) ?? defaultPermissions();
}

/**
 * Registers a browser handler for an app kind on the controller's platform
 * (when it is the browser platform). What `@stapel/pwa` does for `pwa.install`.
 * Returns false when the platform takes no registrations.
 */
export function registerPermissionKind(
  permissions: Permissions,
  kind: PermissionKind,
  handler: BrowserKindHandler
): boolean {
  const platform = permissions.system.platform as { register?: (k: PermissionKind, h: BrowserKindHandler) => void };
  if (typeof platform.register !== "function") return false;
  platform.register(kind, handler);
  return true;
}

/**
 * The prompt a host draws, and the host registration that lets the
 * controller show it.
 *
 * - No argument: the dialog host (`PermissionsHost` uses this) — every prompt
 *   whose scenario's surface is `dialog`.
 * - A scenario id: that inline scenario's own surface (an ask drawn in the
 *   entry point's flow). While mounted, the controller may show it.
 */
export function usePermissionPrompt(scenarioId?: string): PermissionPrompt | null {
  const permissions = usePermissions();
  useEffect(
    () => permissions.attachHost(scenarioId === undefined ? "dialog" : { inline: scenarioId }),
    [permissions, scenarioId]
  );
  const prompt = useSyncExternalStore(permissions.subscribe, permissions.getPrompt, () => null);
  if (prompt === null) return null;
  if (scenarioId === undefined) return prompt.scenario.surface === "dialog" ? prompt : null;
  return prompt.scenario.id === scenarioId ? prompt : null;
}

/**
 * Whether the controller in context can show a rationale for `target` now: a
 * `PermissionsHost` (or that inline scenario's host) is mounted. A surface
 * whose action must not ask the browser cold offers it only while this holds.
 */
export function usePromptHostAttached(target: PromptHostTarget = "dialog"): boolean {
  const permissions = usePermissions();
  const read = useCallback(() => permissions.hasPromptHost(target), [permissions, target]);
  return useSyncExternalStore(permissions.subscribe, read, () => false);
}

/**
 * Holds prompts back while `active` (a toast or snackbar on screen): a prompt
 * that becomes due waits until it is gone instead of stacking on it.
 */
export function useHoldPermissionPrompts(active: boolean): void {
  const permissions = usePermissions();
  useEffect(() => (active ? permissions.hold() : undefined), [permissions, active]);
}

/** What {@link usePermissionRequest} returns. */
export interface PermissionRequestBag {
  /** Runs the scenario: shows what must be shown, resolves with the outcome. */
  readonly request: () => Promise<PermissionOutcome>;
  /** The same, as a nudge (suppressed while another prompt is up). */
  readonly nudge: () => Promise<PermissionOutcome>;
  /** The last outcome, null before the first. */
  readonly outcome: PermissionOutcome | null;
}

/** One scenario's request, bound to the controller in context. */
export function usePermissionRequest(scenario: PermissionScenario): PermissionRequestBag {
  const permissions = usePermissions();
  const [outcome, setOutcome] = useState<PermissionOutcome | null>(null);
  const request = useCallback(async () => {
    const next = await permissions.request(scenario);
    setOutcome(next);
    return next;
  }, [permissions, scenario]);
  const nudge = useCallback(async () => {
    const next = await permissions.nudge(scenario);
    setOutcome(next);
    return next;
  }, [permissions, scenario]);
  return { request, nudge, outcome };
}

/**
 * The status of `kind`, read without prompting; null until read. Re-read
 * when the tab becomes visible again (a person back from the site settings).
 */
export function usePermissionStatus(kind: PermissionKind): PermissionStatus | null {
  const permissions = usePermissions();
  const [status, setStatus] = useState<PermissionStatus | null>(null);
  useEffect(() => {
    let live = true;
    const read = (): void => {
      void permissions.status(kind).then((next) => {
        if (live) setStatus(next);
      });
    };
    read();
    const onVisible = (): void => {
      if (document.visibilityState === "visible") read();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [permissions, kind]);
  return status;
}
