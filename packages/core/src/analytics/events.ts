/**
 * Typed analytics EVENT TYPES (frontend-guardrails §3.1) — the type half of
 * `defineEvent`. The declaration runtime (`defineEvent`, the `prop` builders)
 * and the facade implementation live in `@stapel/analytics`; the TYPES stay
 * here because the {@link import("./types.js").Analytics} seam's typed
 * `track(event, props)` overload is expressed in terms of them, and the seam
 * is what every `@stapel/<module>-react` pair threads through context
 * (slim-wave §21/S1 — impl depends on core, never the reverse).
 *
 * Compile-time contract (via {@link EventProps} + the typed `track`/`tracked`
 * overloads): props declared by the schema are REQUIRED, unknown props are a
 * type error, and `oneOf` narrows to its literal union — a name can't be
 * mistyped and a prop can't be invented.
 */

export type PropType = "string" | "number" | "boolean";

/**
 * A single prop's contract: its runtime type, a human description (REQUIRED —
 * the docstring is not decoration, it is the registry/report copy for this
 * prop), and, for `oneOf`, the closed set of allowed string literals.
 */
export interface PropSpec<T> {
  readonly type: PropType;
  readonly description: string;
  readonly options?: readonly string[];
  /**
   * For an id prop (`prop.id`): the pattern every value must match, as a
   * regular-expression source. A string prop with neither `options` nor
   * `pattern` is free text, which the interaction seam refuses.
   */
  readonly pattern?: string;
  /**
   * The prop may be absent (`prop.optional(…)`): omitted from an emit, never
   * sent as an empty sentinel. Absent = required.
   */
  readonly optional?: boolean;
  /** Phantom carrier for the value type — never present at runtime. */
  readonly __value?: T;
}

/** A prop schema: prop name → its {@link PropSpec}. */
export type PropsSchema = Record<string, PropSpec<unknown>>;

/** The names of the props of `P` declared with `prop.optional(…)`. */
export type OptionalPropKeys<P extends PropsSchema> = {
  [K in keyof P]: P[K] extends { readonly optional: true } ? K : never;
}[keyof P];

type PropValue<S> = S extends PropSpec<infer T> ? T : never;

/**
 * Resolve a prop schema to the plain props object an emit must pass: every
 * prop is required except those declared optional.
 */
export type ResolveProps<P extends PropsSchema> = {
  [K in Exclude<keyof P, OptionalPropKeys<P>>]: PropValue<P[K]>;
} & {
  [K in OptionalPropKeys<P>]?: PropValue<P[K]>;
};

export interface EventDefInput<Name extends string, P extends PropsSchema> {
  /** Event name — a `namespace.object.action` literal (never runtime-built). */
  readonly name: Name;
  /** What the event means, in one line. */
  readonly description: string;
  /** The prop schema; omit for a no-prop event. */
  readonly props?: P;
  /**
   * Optional link to a backend flow id (flows.json). Purely descriptive — it
   * ties an app event to a funnel in the report; validated by the report
   * generator, absent on most events by design.
   */
  readonly flow?: string;
}

/**
 * A defined event. `props` is retained at runtime (the extractor also reads it
 * statically); `__props` is a phantom carrier for the RESOLVED props type used
 * by {@link EventProps}.
 */
export interface EventDef<
  Name extends string,
  Props extends Record<string, unknown>,
> {
  readonly name: Name;
  readonly description: string;
  readonly props: PropsSchema;
  readonly flow?: string;
  /** Phantom carrier for the resolved props type — never present at runtime. */
  readonly __props?: Props;
}

/**
 * A mark: a declared identity that tags an element but records nothing — a
 * landmark a test reads (a status chip, a total), a control that steps a flow
 * machine (the machine records), or an element under a closed opt-out.
 * Declared by `defineMark` in `@stapel/analytics`; projected into
 * `events.json` with `kind: "mark"` by the same static extractor as events.
 */
export interface MarkDef<Name extends string = string> {
  readonly name: Name;
  readonly description: string;
  readonly kind: "mark";
}

/** What a recorded interaction was, set by the seam from the handler it wrapped. */
export type InteractionKind =
  | "click"
  | "long_press"
  | "toggle"
  | "select"
  | "submit"
  | "edit"
  | "drag"
  | "swipe"
  | "scroll"
  | "refresh"
  | "key";

/** Any event definition, regardless of its name or prop shape. */
export type AnyEventDef = EventDef<string, Record<string, unknown>>;

/** The exact props object an emit of `E` must pass (missing/excess = error). */
export type EventProps<E> =
  E extends EventDef<string, infer P> ? P : Record<string, unknown>;
