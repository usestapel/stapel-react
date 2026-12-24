---
"@stapel/listings-react": patch
"@stapel/search-react": patch
---

`@stapel/listings-react`: when the "find more" rail arrow that holds focus
reaches the edge and leaves, focus moves to the opposite arrow, or to the rail
itself when neither arrow has anywhere to go. The rail is a `group` named by its
heading, focusable by script (`tabIndex={-1}`).

README examples in both packages are complete modules that
`check:doc-snippets` can lint.
