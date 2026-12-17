// @stapel/analytics — the analytics facade IMPLEMENTATION (analytics-standard
// §2), restratified out of @stapel/core (slim-wave §21/S1). The TYPE seam
// (`Analytics`, `AnalyticsProvider`, the event-def types) and the context
// plumbing (`AnalyticsContext`, `useAnalytics`, `trackFlowStep`) stay in
// @stapel/core — pairs thread the seam through context and never depend on
// this package. Dependency direction: @stapel/analytics → @stapel/core, only.

// facade
export { createAnalytics, SESSION_IDLE_MS } from "./createAnalytics.js";
// provider adapters (the ONE legal home of vendor wiring — guardrails §3)
export { consoleProvider, stapelCollectorProvider } from "./providers.js";
export type { StapelCollectorOptions } from "./providers.js";
// typed events (frontend-guardrails §3): defineEvent + tracked over the facade
export { defineEvent, prop, ID_PATTERN } from "./defineEvent.js";
export type {
  DefinedEvent,
  FreeStringSpec,
  FreeTextKeys,
  IdSpec,
  OneOfSpec,
} from "./defineEvent.js";
export { createTracked } from "./tracked.js";
export type { TrackedApi, TrackedProps } from "./tracked.js";
export { useTracked } from "./useTracked.js";
// the interaction seam (interaction canon §2.6): one declared identity per
// user-reactive element; the test id is derived from it behind a switch
export { defineMark, testId, safeTestId, INTERACTION_NAME_RE, TEST_ID_KEY_RE } from "./marks.js";
export type { TestIdKey } from "./marks.js";
export { HANDLER_KINDS, interactionKindOf } from "./interactionKinds.js";
export { useInteraction, useScreenScroll } from "./useInteraction.js";
export type {
  Interaction,
  InteractionHandler,
  InteractionHandlers,
  InteractionOptions,
  InteractionOptionsArg,
  HandlerArgs,
  FieldHandler,
  FieldHandlers,
  FieldOptions,
  FieldProps,
  SeamEvent,
  ScrollOptions,
  ScrollProps,
  TagOptions,
  TestIdProps,
  UntrackedReason,
} from "./useInteraction.js";
export {
  createScrollSampler,
  createUserScroll,
  scrollBucket,
  scrollExtent,
  scrollPosition,
  SCROLL_BUCKETS,
  SCROLL_MAX_EVENTS,
  SCROLL_SETTLE_MS,
  SCROLL_FLING_MAX_MS,
} from "./scrollSampler.js";
export type {
  ScrollAnchor,
  ScrollGeometry,
  ScrollSample,
  ScrollSampler,
  UserScrollEvents,
} from "./scrollSampler.js";
export { FREE_TEXT_MAX, isFreeText } from "./pii.js";

// The type seam, re-exported from @stapel/core so this package is
// self-sufficient for consumers (the impl's signatures are expressed in it).
export type {
  Analytics,
  AnalyticsEvent,
  AnalyticsEventKind,
  AnalyticsProvider,
  AnalyticsOptions,
  AnalyticsBatchOptions,
  AnalyticsRateLimit,
  AnalyticsProviderStatus,
  ConsentState,
  InteractionKind,
  MarkDef,
  PiiGuardMode,
  EventDef,
  EventDefInput,
  EventProps,
  AnyEventDef,
  PropSpec,
  PropsSchema,
  PropType,
} from "@stapel/core";
