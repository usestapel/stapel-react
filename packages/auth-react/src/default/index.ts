/**
 * `@stapel/auth-react/default` — the §54 pilot default skin. A separate entry
 * point so consumers who bring their own visuals never pull `antd` (or the
 * bridge) into their bundle; importing this subpath is the opt-in.
 *
 * ```tsx
 * import { AuthPanel } from "@stapel/auth-react/default";
 * // under the pair's <AuthProvider> + core <I18nProvider>:
 * <AuthPanel mode="dark" />
 * ```
 */
export { AuthPanel } from "./AuthPanel.js";
export type { AuthPanelProps, AuthPanelNotice } from "./AuthPanel.js";
export type { PhoneFlagOverrides } from "./PhoneFlag.js";
export {
  ForcedPasswordChangeCard,
  MfaEnrollPanel,
} from "./FirstLoginPanels.js";
export type {
  ForcedPasswordChangeCardProps,
  MfaEnrollPanelProps,
} from "./FirstLoginPanels.js";
export { AccountMenu, accountIdentity } from "./AccountMenu.js";
export type { AccountMenuProps } from "./AccountMenu.js";
export { QrConfirmPanel } from "./QrConfirmPanel.js";
export type { QrConfirmPanelProps } from "./QrConfirmPanel.js";
export { ContactReleasedNotice } from "./ContactReleasedNotice.js";
export { SecuritySettings } from "./SecuritySettings.js";
export type { SecuritySettingsProps } from "./SecuritySettings.js";
export {
  DEFAULT_CHANNEL_PRIORITY,
  REGISTRATION_ANCHORS,
  computeZones,
  enabledChannels,
  enabledRegistrationChannels,
  methodCapabilityLabel,
  resolveInteraction,
} from "../model/channels.js";
export type { AuthZones, ChannelId } from "../model/channels.js";
export * from "./security/index.js";
