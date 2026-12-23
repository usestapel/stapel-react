import { createModuleRuntime } from "@stapel/core";
import type { CreateModuleRuntimeOptions, ModuleRuntime } from "@stapel/core";
import type { ReactNode } from "react";
import { createTasksApi } from "../api/tasksApi.js";
import type { TasksApi } from "../api/tasksApi.js";
import { withAttemptDeadlines } from "../api/writeDeadline.js";
import { TASKS_I18N_KEYS } from "../i18n/keys.js";

/**
 * One step of the priority scale a client offers.
 *
 * `Task.priority` is an unconstrained integer in the table — the backend has no
 * opinion about what 3 means. `GET boards/presets` serves the deployment's
 * configured scale, and {@link DEFAULT_PRIORITY_SCALE} is what the pair falls
 * back to when a host configured none (an empty `PRIORITY_SCALE` is legal).
 */
export interface PriorityStep {
  readonly value: number;
  readonly labelKey: string;
}

export const DEFAULT_PRIORITY_SCALE: readonly PriorityStep[] = [
  { value: 1, labelKey: TASKS_I18N_KEYS.priorityLow },
  { value: 2, labelKey: TASKS_I18N_KEYS.priorityNormal },
  { value: 3, labelKey: TASKS_I18N_KEYS.priorityHigh },
  { value: 4, labelKey: TASKS_I18N_KEYS.priorityUrgent },
];

/**
 * The host's people picker.
 *
 * Assignees are opaque user ids and stapel-tasks resolves none of them — there
 * is no user search in this module, by design. A tenant app knows its members
 * (`@stapel/workspaces-react`), a marketplace knows its profiles, and neither
 * belongs inside a board. So the picker is a SEAM: unfilled, the task sheet
 * shows the assignees it has as read-only chips and says why it cannot offer to
 * change them, instead of drawing a control that could never work.
 */
export interface UserPickerSeam {
  /**
   * Render a control that edits the assignee set. `onChange` replaces the set
   * (the endpoint is a full replace, not a delta).
   */
  render(props: {
    readonly value: readonly string[];
    readonly onChange: (next: readonly string[]) => void;
    readonly disabled: boolean;
  }): ReactNode;
}

/** The header stapel-workspaces reads the active workspace from. */
const DEFAULT_SCOPE_HEADER = "X-Workspace-Id";

export interface CreateTasksRuntimeOptions extends CreateModuleRuntimeOptions {
  /** Resolve an opaque user id to something a person recognises. Unset: the
   * skin renders the id's first segment (`model/format.ts`). */
  readonly userLabel?: (userId: string) => ReactNode;
  /** The host's member picker — see {@link UserPickerSeam}. */
  readonly userPicker?: UserPickerSeam;
  /** Override the priority scale without a round trip (tests, a host that
   * pins its own ladder). The served scale still wins when it is non-empty. */
  readonly priorityScale?: readonly PriorityStep[];
  /** How long one attempt of a card save or assignment may take before it
   * counts as refused. Default {@link DEFAULT_WRITE_TIMEOUT_MS}. */
  readonly writeTimeoutMs?: number;
  /**
   * The workspace this runtime acts in, for a host with several. Part of every
   * query key but the vocabulary's, and sent as `scopeHeader`. Build one
   * runtime per workspace. Only `undefined` means no scope: a blank or
   * non-printable-ASCII string throws, so render the pane once the id is known.
   */
  readonly scopeKey?: string;
  /** The request header that carries `scopeKey`. Default `X-Workspace-Id`.
   * `null`: cache partition only, no header. Not an HTTP token: throws. */
  readonly scopeHeader?: string | null;
  /** `false` hides Create board, Archive board and Manage columns, for a
   * person without the backend's admin permission. Default `true`. */
  readonly canManageBoards?: boolean;
}

export const DEFAULT_WRITE_TIMEOUT_MS = 30_000;

/**
 * The wired tasks runtime — core's `ModuleRuntime` bound to this pair's API
 * (slim wave §21/S2), plus the three host seams above. The returned `client` is
 * what the host injects into core's `StapelConfigProvider`; auth token/refresh
 * and the verification-403 seam are supplied by the host's auth runtime on the
 * shared client, and this pair does not re-implement them.
 */
export interface TasksRuntime extends ModuleRuntime<TasksApi> {
  readonly userLabel: ((userId: string) => ReactNode) | null;
  readonly userPicker: UserPickerSeam | null;
  readonly priorityScale: readonly PriorityStep[];
  readonly writeTimeoutMs: number;
  readonly scopeKey: string | null;
  readonly canManageBoards: boolean;
}

function checkedScopeKey(value: unknown): string | null {
  if (value === undefined) return null;
  if (
    typeof value !== "string" ||
    value.trim() === "" ||
    !/^[\x20-\x7e]+$/.test(value)
  ) {
    throw new Error(
      `createTasksRuntime: scopeKey must be undefined or a non-blank printable ASCII string, got ${JSON.stringify(value)}`
    );
  }
  return value;
}

function checkedScopeHeader(value: unknown): string | null {
  if (value === undefined) return DEFAULT_SCOPE_HEADER;
  if (value === null) return null;
  if (typeof value !== "string" || !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(value)) {
    throw new Error(
      `createTasksRuntime: scopeHeader must be an HTTP header name or null, got ${JSON.stringify(value)}`
    );
  }
  return value;
}

/** The host's headers with the scope replacing any spelling of its header. */
function withScopeHeader(
  headers: Record<string, string> | undefined,
  name: string,
  value: string
): Record<string, string> {
  const lower = name.toLowerCase();
  const others = Object.entries(headers ?? {}).filter(
    ([key]) => key.toLowerCase() !== lower
  );
  return { ...Object.fromEntries(others), [name]: value };
}

export function createTasksRuntime(
  options: CreateTasksRuntimeOptions
): TasksRuntime {
  const scopeKey = checkedScopeKey(options.scopeKey);
  const scopeHeader = checkedScopeHeader(options.scopeHeader);
  const base = createModuleRuntime(createTasksApi, {
    ...options,
    ...(scopeKey !== null && scopeHeader !== null
      ? {
          defaultHeaders: withScopeHeader(
            options.defaultHeaders,
            scopeHeader,
            scopeKey
          ),
        }
      : {}),
    fetch: withAttemptDeadlines(
      options.fetch ?? globalThis.fetch.bind(globalThis)
    ),
  });
  return {
    ...base,
    userLabel: options.userLabel ?? null,
    userPicker: options.userPicker ?? null,
    priorityScale: options.priorityScale ?? DEFAULT_PRIORITY_SCALE,
    writeTimeoutMs: options.writeTimeoutMs ?? DEFAULT_WRITE_TIMEOUT_MS,
    scopeKey,
    canManageBoards: options.canManageBoards ?? true,
  };
}
