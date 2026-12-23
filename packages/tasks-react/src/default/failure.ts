import { toFlowError } from "../flows/errors.js";
import type { TasksErrorRenderer } from "./types.js";

/** The host's view of a failure, or `undefined` for the skin's own. */
export function hostFailure(
  render: TasksErrorRenderer | undefined,
  thrown: unknown,
  retry: () => void,
  stale = false
): ReturnType<TasksErrorRenderer> {
  return render?.({ error: toFlowError(thrown), retry, stale });
}
