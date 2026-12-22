// Service-worker side: import into a service worker the app bundles itself
// (`installPushHandlers(self as unknown as PushHandlerScope, { defaultUrl: "/" })`).
// The Vite plugin's default `sw.js` is this same function, inlined.
export { installPushHandlers } from "./handlers.js";
export type { PushHandlerCaches, PushHandlerOptions, PushHandlerScope, PushHandlerWindow } from "./handlers.js";
