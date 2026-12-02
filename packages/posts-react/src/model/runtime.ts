import { createModuleRuntime } from "@stapel/core";
import type { CreateModuleRuntimeOptions, ModuleRuntime } from "@stapel/core";
import { createPostsApi } from "../api/postsApi.js";
import type { PostsApi } from "../api/postsApi.js";
import { clearClientKeys, defaultClientKeyStorage } from "./clientKey.js";

/**
 * The wired posts runtime — core's `ModuleRuntime` bound to this pair's API.
 * The returned `client` is what the host injects into core's
 * `StapelConfigProvider` (as the default or the `"posts"` module client).
 * Auth token/refresh and the verification-403 seam come from the host's auth
 * runtime on the shared client — this pair does not re-implement them.
 *
 * The one thing the pair caches outside core's query layer is the per-draft
 * `client_key` (see `clientKey.ts`); the default logout hook wipes those so a
 * shared device does not hand one person's pending draft key to the next.
 */
export type PostsRuntime = ModuleRuntime<PostsApi>;

export type CreatePostsRuntimeOptions = CreateModuleRuntimeOptions;

export function createPostsRuntime(
  options: CreatePostsRuntimeOptions
): PostsRuntime {
  return createModuleRuntime(createPostsApi, {
    ...options,
    onLogout:
      options.onLogout ??
      (() => {
        clearClientKeys(defaultClientKeyStorage());
      }),
  });
}
