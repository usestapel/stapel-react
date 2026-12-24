# @stapel/permissions-react

## 0.2.1

### Patch Changes

- 16f4de8: Peer range on `@stapel/tokens-antd` widened from `>=0.23.0` to `>=0.20.0`; no code change. Hosts on tokens-antd 0.20–0.22 can install it.

## 0.2.0

### Minor Changes

- a1fcad5: A surface can ask whether a rationale can be shown before it offers an action: `Permissions.hasPromptHost(target = "dialog")` says whether a host that draws that target's prompts is mounted, `subscribe` now also fires when a host attaches or detaches, and `usePromptHostAttached(target?)` reads it in React. Chat's attach menu offers "Location" only while it holds, so the geolocation ask always goes through the scenario's sheet instead of the browser cold.

### Patch Changes

- 6013ea6: Camera and microphone: a grant the page received holds for the page. After `getUserMedia` succeeds, the kind reads `granted` until the Permissions API reports `denied` (the in-page grant is then forgotten), so "allow this time" in Chrome, an unremembered grant in Firefox and Safari's missing answer no longer make a recorder ask on every start.

## 0.1.1

### Patch Changes

- af6a821: First release through the trusted publisher; no code change.

## 0.1.0

### Minor Changes

- New package: one permissions layer for the web, ported from the Kotlin `stapel-permissions` model — open kind registry, statuses as data, essential vs opportunistic scenarios, the decision table, per-scenario 24 h cooldowns, the refusal that evolves into "don't show again", stored prompt state, the browser platform (notifications, camera, microphone, geolocation, clipboard-read, persistent storage), and a rationale surface (bottom sheet on a phone, modal otherwise) with en/ru/es copy.
