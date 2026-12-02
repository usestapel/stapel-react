import type { Context, ReactElement, ReactNode } from "react";
import { createModuleContext } from "@stapel/core";
import type { Analytics, ModuleContextKit } from "@stapel/core";
import type { PostsApi } from "../api/postsApi.js";
import type { PostsRuntime } from "./runtime.js";

/**
 * The wired PostsRuntime shared through React context. One reviewed copy of
 * this plumbing lives in `@stapel/core` (`createModuleContext`); this module
 * binds it under the pair's public names.
 */
const kit: ModuleContextKit<PostsRuntime> =
  createModuleContext<PostsRuntime>("Posts");

export const PostsRuntimeContext: Context<PostsRuntime | null> =
  kit.RuntimeContext;

export const usePostsRuntime: () => PostsRuntime = kit.useRuntime;

export const usePostsApi: () => PostsApi = kit.useApi;

export const usePostsAnalytics: () => Analytics | null = kit.useAnalytics;

/**
 * Provides the wired {@link PostsRuntime} to every posts hook below it.
 * Renders nothing of its own — the pair is headless.
 *
 * ```tsx
 * const runtime = createPostsRuntime({ baseUrl: "/posts/api/v1/" });
 * <PostsProvider runtime={runtime}>{app}</PostsProvider>
 * ```
 */
export const PostsProvider: (props: {
  runtime: PostsRuntime;
  children: ReactNode;
}) => ReactElement = kit.Provider;
