---
"@stapel/core": patch
---

The `/me` cache persister survives a blocked `localStorage`: with cookies blocked or in a sandboxed third-party frame the getter throws `SecurityError` (even `typeof localStorage` throws), which made it throw on read, write and clear; it now reads and writes nothing there. `defaultPersistStorage()` and `createRepository()` keep throwing in that case, by contract (`createCatalogStore` turns it into its "running unpersisted" warning); callers that must not fail catch it. The `AnalyticsOptions.storage` doc names the analytics queue's own default (localStorage).
