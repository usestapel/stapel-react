/**
 * A mutation that belongs to one thread. `mutate` writes to the conversation
 * of the render it was taken from, whatever the hook has been given since: a
 * mutation observer builds from its latest options, so once those are for
 * another conversation the mutation is built here from its own.
 */
import { useCallback, useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { MutationKey, UseMutateFunction, UseMutationOptions, UseMutationResult } from "@tanstack/react-query";
import type { StapelApiError } from "@stapel/core";

export type ThreadMutationOptions<TData, TVars> = UseMutationOptions<TData, StapelApiError, TVars> & {
  /** Names the conversation; an attempt under way keeps the options it began with. */
  readonly mutationKey: MutationKey;
};

const same = <TVars>(vars: TVars): TVars => vars;

/**
 * `observed` is the caller's own `useMutation(options)`. `options` is memoized
 * there: its identity is what a `mutate` is bound to.
 */
export function useBoundToThread<TData, TVars>(
  options: ThreadMutationOptions<TData, TVars>,
  observed: UseMutationResult<TData, StapelApiError, TVars>,
  /** Settles the variables before the mutation exists; stable while `options` is. */
  prepare: (vars: TVars) => TVars = same
): UseMutationResult<TData, StapelApiError, TVars> {
  const queryClient = useQueryClient();
  const { mutateAsync: observe } = observed;
  // Whose options the observer holds.
  const holds = useRef<ThreadMutationOptions<TData, TVars> | null>(null);
  useEffect(() => {
    holds.current = options;
    return () => {
      holds.current = null;
    };
  }, [options]);

  const mutateAsync = useCallback<typeof observe>(
    async (vars, callbacks) => {
      const context = { client: queryClient, meta: undefined, mutationKey: options.mutationKey };
      const ready = prepare(vars);
      if (holds.current === options) return observe(ready, callbacks);
      const mutation = queryClient.getMutationCache().build(queryClient, options);
      return mutation.execute(ready).then(
        (data) => {
          callbacks?.onSuccess?.(data, ready, undefined, context);
          callbacks?.onSettled?.(data, null, ready, undefined, context);
          return data;
        },
        (error: StapelApiError) => {
          callbacks?.onError?.(error, ready, undefined, context);
          callbacks?.onSettled?.(undefined, error, ready, undefined, context);
          throw error;
        }
      );
    },
    [observe, prepare, queryClient, options]
  );
  const mutate = useCallback<UseMutateFunction<TData, StapelApiError, TVars>>(
    (vars, callbacks) => {
      mutateAsync(vars, callbacks).catch(() => undefined);
    },
    [mutateAsync]
  );
  // The spread loses the status discriminant; the parts are one result's own.
  return { ...observed, mutate, mutateAsync } as UseMutationResult<TData, StapelApiError, TVars>;
}
