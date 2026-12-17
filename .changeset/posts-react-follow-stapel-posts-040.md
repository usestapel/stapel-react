---
"@stapel/posts-react": minor
---

Follow stapel-posts 0.4.0 (pin moves from 0.2.2).

- Per-post reach: `Post` carries `reach` (`scope | author`) and `reach_editable`; the kind carries `read`, `reach_default` and `author_changes_reach`. New `useSetPostReach` hook and `api.setReach` for `POST posts/<id>/reach/`; `postActions(post).setReach`, `postReach`, `postReachKey` and the `posts.reach.*` keys (en, ru, es) for UI. `useCreatePost` may send `reach`, and on a replayed create a differing `reach` is listed in `unconverged` (change it with `useSetPostReach`).
- `finished` state flag and the `finished=` list filter (`usePosts({ finished })`), plus `isFinished(post)`.
- History accepts the new `reach` axis.
- New error keys: `error.400.posts_reach_invalid`, `error.400.posts_reach_not_allowed`, `error.409.posts_client_key_reused` (generated en/ru/es texts).

Behaviour changes consumers now see from the backend: a card read without a viewer hides author-only and addressed posts, and event payloads carry `reach`.
