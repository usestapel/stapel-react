import { createRepository } from "@stapel/core";
import type { Repository } from "@stapel/core";

const KEY = "sign-up-step";

/** Without a store a reload draws the form. */
async function onStore<T>(run: (store: Repository<string>) => Promise<T>): Promise<T | undefined> {
  try {
    return await run(createRepository("auth", { scope: "app", storage: "local" }));
  } catch {
    return undefined;
  }
}

/**
 * Names the account and page of a sign-up whose last step is on screen, for the
 * page load that may follow. The session clears it at every sign-out.
 */
export const signUpStep = {
  read: (): Promise<string | undefined> => onStore((store) => store.get(KEY)),
  keep: (mark: string): Promise<void> => onStore((store) => store.set(KEY, mark)),
  forget: (): Promise<void> => onStore((store) => store.del(KEY)),
};
