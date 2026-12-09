---
"@stapel/permissions-react": minor
---

A surface can ask whether a rationale can be shown before it offers an action: `Permissions.hasPromptHost(target = "dialog")` says whether a host that draws that target's prompts is mounted, `subscribe` now also fires when a host attaches or detaches, and `usePromptHostAttached(target?)` reads it in React. Chat's attach menu offers "Location" only while it holds, so the geolocation ask always goes through the scenario's sheet instead of the browser cold.
