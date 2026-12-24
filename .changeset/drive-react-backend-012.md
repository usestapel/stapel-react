---
"@stapel/drive-react": patch
---

Pairs stapel-docs 0.12.0.

### Upgrade

- **Declared backend range: `>=0.12 <0.13`** (was `>=0.10 <0.11`). stapel-docs 0.11 and 0.12 only add to the wire; this pair sends nothing new, but older backends are outside the declared range.
- **Two new error keys** with en, ru and es texts: `error.403.delegation_scope` and `error.403.docs_delegated_content`. A host with its own bundles adds them.
- The regenerated schema types carry the new list parameters (`limit`, `anchor`, `direction`) and the `X-Docs-Has-More` header. The pair does not page the lists.
