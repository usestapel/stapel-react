---
"@stapel/posts-react": minor
---

First release: the headless React pair for stapel-posts 0.2.0 — short posts
and tracked requests. A typed client for every operation under
`/posts/api/v1/`, TanStack Query hooks for kinds, filtered lists (anchor
paging for `newest`, position paging for every other ordering, deduped by
`postsFromPages`), detail, history, assignments and audience preview; and
mutations for create (one `client_key` per draft, persisted with a
`draftId`, shared in-flight, so a double submit or an offline replay never
makes two posts), edit (optimistic, rolled back), delete (optimistic),
publication moves, lifecycle transitions (`from_state` from the cache, a 409
lifted to `PostStateConflictError`), assignment and opening the discussion
room (ids only). Pure helpers read the viewer's rights from the response
(`postActions`, `availableTransitions`, `attentionBucket`, `postStatusKey`,
`postStateLabel`). No `/default` skin and no component library.
