// @stapel/permissions-react — one permissions layer for the web, the port of
// the Kotlin layer's model (stapel-kmp `stapel-permissions`): kinds, statuses
// as data, scenarios (essential vs opportunistic), the pure decision machine,
// per-scenario cooldowns and the refusal evolution, the persisted prompt
// state, the browser platform and the controller. Headless: no antd here; the
// rationale surface is the `./default` subpath.

// The model (no React, no DOM).
export { PermissionKinds, PREDEFINED_PERMISSION_KINDS, permissionKind, isPermissionId } from "./model/kinds.js";
export type { PermissionKind } from "./model/kinds.js";
export { PermissionStatuses, allowsUse } from "./model/status.js";
export type { PermissionStatus, GrantLimit, UnsupportedReason, SystemAnswer } from "./model/status.js";
export {
  defineScenario,
  promptTextKeys,
  PROMPT_STEPS,
  PROMPT_TEXT_PREFIX,
  GENERIC_COPY_ID,
  DEFAULT_COOLDOWN_MS,
} from "./model/scenario.js";
export type {
  PermissionScenario,
  ScenarioInput,
  ScenarioPurpose,
  PromptStep,
  StepTexts,
  PromptTexts,
  PromptCooldowns,
  PromptSurface,
} from "./model/scenario.js";
export { decide, reconcile } from "./model/decide.js";
export type { PermissionDecision, SuppressReason } from "./model/decide.js";
export {
  EMPTY_RECORD,
  EMPTY_PROMPT_STATE,
  lastDeniedShown,
  recordShown,
  recordOf,
  withRecord,
  withAnswer,
  encodePromptState,
  decodePromptState,
  memoryPromptStore,
  repositoryPromptStore,
} from "./model/state.js";
export type { ScenarioRecord, PermissionPromptState, PermissionPromptStore } from "./model/state.js";
export { SystemPermissions, NO_PERMISSION_PLATFORM } from "./model/platform.js";
export type { PermissionPlatform, PermissionRequestResult } from "./model/platform.js";
export { Permissions, PermissionPrompt, createPermissions, isGranted } from "./model/controller.js";
export type { PermissionOutcome, PromptChoice, PromptHostTarget, PermissionsOptions } from "./model/controller.js";

// The browser.
export { browserPermissionPlatform } from "./browser/platform.js";
export type { BrowserKindHandler, BrowserPlatformOptions, BrowserPermissionPlatform } from "./browser/platform.js";

// React.
export {
  PermissionsProvider,
  usePermissions,
  defaultPermissions,
  registerPermissionKind,
  usePermissionPrompt,
  usePromptHostAttached,
  useHoldPermissionPrompts,
  usePermissionRequest,
  usePermissionStatus,
} from "./react/context.js";
export type { PermissionsProviderProps, PermissionRequestBag } from "./react/context.js";
export { usePromptCopy, usePermissionsT, promptCopyKeys, registerPermissionsFloor } from "./react/copy.js";
export type { PromptCopy } from "./react/copy.js";

// i18n (the en floor; ru/es are subpaths).
export { PERMISSIONS_I18N_KEYS, permissionsI18nBundleEn, registerPermissionsI18n } from "./i18n/keys.js";
