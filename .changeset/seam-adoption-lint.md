---
"@stapel/eslint-plugin": minor
---

Interaction-seam lint fixes from the first consumer adopting the seam.

- `known-event` reads the app projection `stapel-events gen` writes (`{ schema: 1, events: [...] }`, discovered as `events.json` next to the app's package.json or named by `settings.stapel.eventsCatalog`) besides package manifests, and checks every interaction-seam call (`ix`, `ix.handlers`, `ix.field`, `ix.scroll`, `ix.mark`, `ix.flow`, `ix.untracked`) with string, same-file or relatively imported declarations (barrels followed). New report `markAsEvent`: a mark where an event is needed. An app that commits its `events.json` gets the rule armed without configuration.
- `interaction-through-seam`: a kit leaf may guard a forwarded counting handler (`if (disabled || loading) return; onClick?.(e);`, `disabled ? undefined : onClick`) and stay clean while its caller counts; a local handler that only forwards a non-counting parameter is now `forwardedRaw` instead of `rawHandler`. `onScroll` counts on every component (a scroll area that forwards it is clean; `<Comp onScroll={raw} />` is now reported at the caller). An overflow container is satisfied by a seam or forwarded `onScroll`, or by `ix.untracked(mark, "passthrough", …)` when it renders a wired inner scroller (new report `passthroughUnwired` otherwise). The overflow message points bottom-anchored live content to `ix.scroll(event, { anchor: "end" })`; `"stream"` still does not satisfy it.
