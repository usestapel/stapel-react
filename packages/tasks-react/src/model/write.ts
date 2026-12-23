/**
 * What every mutation of this package takes, and the runtime it was made under.
 *
 * A mutation outlives the render that started it: offline it waits paused, and
 * its options are replaced by whatever the re-rendered hook holds by then — the
 * next workspace's client. So the runtime is fixed when the write is made. It
 * is kept beside the variables, not in them: core persists paused mutations,
 * and a client full of functions cannot be structured-cloned.
 *
 * A write restored from storage runs nowhere: no mutation here has a key or
 * registered defaults, so TanStack finds no function for it and sends nothing.
 */
import { useCallback } from "react";
import { useTasksRuntime } from "./context.js";
import type { TasksRuntime } from "./runtime.js";

export interface Write<T> {
  readonly input: T;
}

const runtimes = new WeakMap<object, TasksRuntime>();

/** Wraps a mutation's input; call it where the person acted. */
export function useWrite(): <T>(input: T) => Write<T> {
  const runtime = useTasksRuntime();
  return useCallback(
    <T>(input: T): Write<T> => {
      const write = { input };
      runtimes.set(write, runtime);
      return write;
    },
    [runtime]
  );
}

export function runtimeOf(write: Write<unknown>): TasksRuntime {
  const runtime = runtimes.get(write);
  if (runtime === undefined) {
    throw new Error("tasks: a write restored from storage is not sent");
  }
  return runtime;
}
