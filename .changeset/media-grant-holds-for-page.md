---
"@stapel/permissions-react": patch
---

Camera and microphone: a grant the page received holds for the page. After `getUserMedia` succeeds, the kind reads `granted` until the Permissions API reports `denied` (the in-page grant is then forgotten), so "allow this time" in Chrome, an unremembered grant in Firefox and Safari's missing answer no longer make a recorder ask on every start.
