/**
 * The pair's flow registry — a re-export of the GENERATED one.
 *
 * stapel-posts annotates two flows (`posts.publish`, `posts.track`) with
 * `@flow_step` on the endpoints they run through, so `pnpm gen:flows` emits
 * `./generated/flows.gen.ts` from the backend's own `docs/flows.json`. Binding
 * the public names here keeps the pair's surface stable across a regeneration.
 */
export { POSTS_FLOWS, flowEndpoints } from "./generated/flows.gen.js";
export type {
  PostsFlowId,
  PostsFlowSpec,
  FlowEndpoint,
} from "./generated/flows.gen.js";
