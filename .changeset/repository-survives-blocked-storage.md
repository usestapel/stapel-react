---
"@stapel/core": patch
---

`createRepository` with `storage: "local"` or `"indexeddb"` no longer throws
where the browser blocks storage (cookies blocked, a sandboxed third-party
frame). The repository keeps its values in memory: they are gone after a reload,
and nothing reports that.

A repository that names no `storage`, and `defaultPersistStorage()`, still
throw there, so `createCatalogStore` still says it runs unpersisted.
