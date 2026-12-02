---
"@stapel/auth-react": minor
---

The sign-in page logic that lived only inside the antd skin is exported from the root, so a page in any CSS paradigm drives the same behaviour: channel discovery and zones (`computeZones`, `enabledChannels`, `enabledRegistrationChannels`, `resolveInteraction`, `methodIconSvg`, `methodInteraction`, `methodCapabilityLabel`, `DEFAULT_CHANNEL_PRIORITY`, `REGISTRATION_ANCHORS`, types `ChannelId`, `AuthZones`) and the one-time-code screen (`otpStage`, `useOtpChannel`, `useResendCooldown`, `useOtpCodeEntry`, `DEFAULT_OTP_LENGTH`, `RESEND_COOLDOWN_FALLBACK_S`, types `OtpStage`, `OtpChannelInfo`, `ResendCooldown`, `OtpCodeEntry`, `OtpCodeEntryOptions`). The default skin's `OtpPanel` is built on them; `/default` keeps re-exporting the channel names.
