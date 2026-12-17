---
"@stapel/analytics": patch
---

Delivery is idempotent by construction: a collector no longer receives the same event id again after full page loads, unloads with a batch in flight, or a second tab.

Observed on a consumer's stand: duplicate rows by (source, event id), up to six copies of one page view, from sessions with many full page loads. The page-hide beacon was recorded by the second of two sequential IndexedDB writes, which an unloading page never finished, so every next page restored and sent the already delivered events again (same ids). A batch in flight at unload, a second tab restoring the same queue, and an attempt that timed out but still landed duplicated the same way.

- The event id is minted with the call (the off-state replay keeps it) and never changes.
- An event leaves the persisted queue only on a receipt: a 2xx answer, or a beacon the browser accepted. A late answer after `providerTimeoutMs` still counts, and an attempt that timed out is not beaconed again while it may land.
- The attempt time is persisted before a request leaves; a page that loads while it may be in flight waits out a lease (2 minutes, or twice `providerTimeoutMs`) before sending it again, with the same id.
- Each tab persists its own queue (`<persistKey>:q:<tab>`), written whole in the page-hide turn and released on unload; a tab silent past the lease is taken over by another, under a Web Lock where available. A queue persisted by 0.4 is taken over once.
- The queue lives in `localStorage` by default (through `createRepository`, app scope), so the page-hide write lands; consent and the anonymous id stay in the core persist store. An asynchronous `storage` you pass may repeat a beacon sent during unload once, after the lease.
- Offline (`navigator.onLine === false`) a page hide sends no beacon, in the facade and in the collector's hidden-page send; the queue goes with the next page.
- Blocked storage (cookies off, a sandboxed frame: the `localStorage` getter throws) no longer stops `createAnalytics` at construction; the queue falls back to memory, also with an older `@stapel/core`.
- `flush()` called while a delivery runs now waits for it.

Exposure that remains by design: an accepted beacon is the receipt, so a beacon the collector refused or never received (429, 5xx, a dropped connection) is not re-sent; at most the unflushed tail at a hide (one batch, about 10 s). Once the collector drops a stored (source, event id) at write time, a beacon can stay in flight for the lease and be re-sent once with the same id.

Still at-least-once (same id): a request that reached the collector but whose answer never arrived. A collector that drops an already stored (source, event id) at write time closes it.
