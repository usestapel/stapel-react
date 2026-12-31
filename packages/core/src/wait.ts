/** The outcome of `work`, or of `late` when `ms` have passed. What comes after that is ignored. */
export async function within<T>(ms: number, work: () => T | Promise<T>, late: () => T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
    // Node would stay alive for it.
    (timer as { unref?: () => void }).unref?.();
  }).then(late);
  try {
    return await Promise.race([(async () => work())(), limit]);
  } finally {
    clearTimeout(timer);
  }
}

/** The outcome of `work`, unless the caller aborts first: then the caller's reason. */
export async function unlessAborted<T>(
  signal: AbortSignal | undefined,
  work: T | Promise<T>
): Promise<T> {
  if (!signal || !(work instanceof Promise)) return work;
  let onAbort = (): void => {};
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => {
      const plain = Object.assign(new Error("The request was aborted"), { name: "AbortError" });
      reject((signal.reason as Error | undefined) ?? plain);
    };
    if (signal.aborted) onAbort();
    signal.addEventListener("abort", onAbort);
  });
  try {
    return await Promise.race([work, aborted]);
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}
