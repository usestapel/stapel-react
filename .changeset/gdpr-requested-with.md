---
"@stapel/gdpr-react": patch
---

Requests that change something carry `X-Requested-With: XMLHttpRequest`, as in `@stapel/auth-react`: closing an account and cancelling it, asking for an export and downloading it, erasures, data requests.

Nothing to change in host code. A service on another origin has to allow the header in its CORS list; `django-cors-headers` does by default.
