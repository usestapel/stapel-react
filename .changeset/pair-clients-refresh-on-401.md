---
"@stapel/core": minor
"@stapel/auth-react": minor
---

Every pair's client now refreshes the session on 401. Only the auth pair's own
client did: `createModuleRuntime` built the others with no token, no
`onAuthRefresh` and no step-up handler, so an expired access cookie surfaced as
a failed load on any screen backed by another pair. `createAuthRuntime` now
registers the auth seam (`registerAuthSeam`), and `createModuleRuntime` (and a
`StapelConfigProvider` given only `baseUrl`) follows it. Hosts change nothing.
