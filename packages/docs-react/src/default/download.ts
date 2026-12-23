/**
 * Opening a minted download address, for the places of this skin that have a
 * download control. Only a web address is opened; anything else is an error,
 * shown the same way as a mint that failed.
 */
import { useMutation } from "@tanstack/react-query";
import { safeHref, WEB_SCHEMES } from "@stapel/core/url";

/** The address to open for `url`, or `null` when it is not a web address. */
export function downloadHref(url: string): string | null {
  return safeHref(url, { schemes: WEB_SCHEMES });
}

/** The failure for a minted address that {@link downloadHref} did not accept. */
export const REFUSED_DOWNLOAD: Error = new Error(
  "The download address is not a web address."
);

/** Open a value {@link downloadHref} returned. */
export function openDownload(href: string): void {
  window.open(href, "_blank", "noopener");
}

export interface Download<TVariables> {
  start(variables: TVariables): void;
  /** A failed mint or a refused address; `null` otherwise. */
  readonly error: unknown;
  reset(): void;
}

/**
 * Mint on the click, then open. A refusal is the mint's answer and not its
 * failure, so a host's retry setting does not ask again; and nothing opens
 * once the surface is gone, because the opening belongs to the `mutate` call.
 * `retry: false` keeps a failed mint to one request; left out, the host's
 * default for mutations applies.
 */
export function useDownload<TVariables>(
  mint: (variables: TVariables) => Promise<string>,
  options: { readonly retry?: false } = {}
): Download<TVariables> {
  const mutation = useMutation<string | null, unknown, TVariables>({
    mutationFn: async (variables) => downloadHref(await mint(variables)),
    ...options,
  });
  return {
    start: (variables) => {
      mutation.mutate(variables, {
        onSuccess: (href) => {
          if (href !== null) openDownload(href);
        },
      });
    },
    error: mutation.data === null ? REFUSED_DOWNLOAD : mutation.error,
    reset: mutation.reset,
  };
}
