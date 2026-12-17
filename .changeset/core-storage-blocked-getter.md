---
"@stapel/core": patch
---

Storage probes survive a blocked `localStorage`/`indexedDB`. With cookies blocked or in a sandboxed third-party frame the getter throws `SecurityError` (even `typeof localStorage` throws), which made `defaultPersistStorage()`, `createRepository()` and the `/me` cache persister throw. They now fall back to memory (the persister reads and writes nothing). The `AnalyticsOptions.storage` doc names the analytics queue's own default (localStorage).
