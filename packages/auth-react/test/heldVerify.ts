/** A `fetch` that holds the answer to a submitted code until the test lets it through. */
export interface HeldVerify {
  readonly fetch: typeof globalThis.fetch;
  /** The server has the code and has answered; the page has not seen it. */
  readonly answered: () => boolean;
  /** Was the request given up by the page? */
  readonly aborted: () => boolean;
  readonly release: () => void;
}

/** `late`: the answer comes through although the request was given up. */
export function holdVerify({ late }: { readonly late: boolean }): HeldVerify {
  let release = (): void => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let answered = false;
  let signal: AbortSignal | null | undefined;
  return {
    fetch: async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (!url.endsWith("/verify/")) return globalThis.fetch(input, init);
      signal = init?.signal;
      const response = await globalThis.fetch(input, { ...init, signal: null });
      answered = true;
      await gate;
      if (!late) signal?.throwIfAborted();
      return response;
    },
    answered: () => answered,
    aborted: () => signal?.aborted === true,
    release: () => release(),
  };
}
