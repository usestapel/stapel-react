---
"@stapel/moderation-react": minor
---

`antd` and `@stapel/tokens-antd` are optional peers now, like every other pair's: installing the pair for its headless root no longer pulls antd into the tree. The refusal → i18n key mappers and the policy copy are exported from the root (`reportRefusalKey`, `appealRefusalKey`, `caseRefusalKey`, `appealResolveRefusalKey`, `usePolicyText`, type `PolicyText`), so every skin reads one table.
