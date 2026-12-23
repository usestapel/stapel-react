---
"@stapel/core": minor
"@stapel/auth-react": minor
---

A flag in front of the phone field, decided by the typed prefix.

- New entry `@stapel/core/phone`: `phoneCountry(input)` names the country of a number from its calling code (`+7` is `RU`, `KZ` when 6 or 7 follows; `+1` is split by area code; other shared codes give their main country) and returns `null` while none matches; `{ prefer }` names the country to show while the digits have not told the countries of a shared code apart; `flagEmoji(iso2)` draws it. No React, no dependency.
- `createAuthRuntime({ phone: { flag: true } })` shows the flag, or a globe, in every phone field of the default skin, with the field's default country while national digits are being entered and the country read from the number once there is one. Off by default. `usePhoneEntry` reports it as `prefixCountry`, and `<AuthPanel phoneFlagOverrides>` replaces the images.
