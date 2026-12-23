/**
 * Opening a minted download address, for the three places of this skin that
 * have a download control. Only a web address is opened; anything else is an
 * error, shown the same way as a mint that failed.
 */
import { useMutation } from "@tanstack/react-query";
import type { UseMutationResult } from "@tanstack/react-query";
import { safeHref, WEB_SCHEMES } from "@stapel/core/url";

/** The address to open for `url`, or `null` when it is not a web address. */
export function downloadHref(url: string): string | null {
  return safeHref(url, { schemes: WEB_SCHEMES });
}

/** The failure for a minted address that {@link downloadHref} did not accept. */
export function refusedDownload(): Error {
  return new Error("The download address is not a web address.");
}

/** Open a value {@link downloadHref} returned. */
export function openDownload(href: string): void {
  window.open(href, "_blank", "noopener");
}

/** Mint on the click and open; a failed mint and a refusal are both `error`. */
export function useDownload<TVariables>(
  mint: (variables: TVariables) => Promise<string>
): UseMutationResult<string, unknown, TVariables> {
  return useMutation<string, unknown, TVariables>({
    mutationFn: async (variables) => {
      const href = downloadHref(await mint(variables));
      if (href === null) throw refusedDownload();
      openDownload(href);
      return href;
    },
  });
}
