---
"@stapel/auth-react": minor
---

**Upgrade.** The code cells have no `stapel-auth-otp-N` class. A host stylesheet that targets it uses `.stapel-auth-code-cell` (with `data-filled` and `data-invalid`), or the host sets `codeCells: "antd"`.

A host with its own design gets its own one-time-code cells in the default skin. The three ways, for every code field (sign-in, authenticator set-up, password and contact change):

- **antd's own field**: `createAuthRuntime({ codeCells: "antd" })` draws `Input.OTP`, with its class names and its narrow cells. It does less on retyping, clearing, pasting and input methods; `MODULE.md`, "Restyling the code cells", lists what.
- **Custom properties**: `--stapel-auth-code-cell-width`, `-height`, `-gap`, `-font-size`, `-font-weight`, `-color`, `-background`, `-border-width`, `-border-color`, `-radius`, `-shadow`.
- **Selectors**: `.stapel-auth-code-row`, `.stapel-auth-code-cell` with `data-filled` and `data-invalid`.

A host that sets none of these keeps its cells, in its theme's border, radius and colours. A theme with controls taller than 48 px gets cells of that height, and one with `fontSizeLG` above 22 px digits of that size.

The `default` entry is 0.46 KB larger, measured 81.07 KB, for the properties, the states and the choice of antd's field; its size cap goes from 80.7 to 81.3 KB.

Known limits: not checked in Safari or Firefox, on a real phone, with a screen reader, or in a host with a theme of its own. The look needs a browser with `revert-layer` and container units (`cqi`).
