---
"@stapel/core": minor
---

`StapelRequestOptions.omitToken`: sends one request without the client's token and without its 401 → refresh → retry, for a call that must not depend on the current session. Cookies follow `credentials` as before. Additive; requests without the option are unchanged.
