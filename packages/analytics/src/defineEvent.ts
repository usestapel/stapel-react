/**
 * Typed analytics events (frontend-guardrails §3.1). An event is a LITERAL
 * object — a namespaced name, a prop schema in which every prop carries its
 * OWN docstring, and a description for the event itself — declared
 * feature-side next to the code that emits it. `events.json` is a STATIC
 * projection of these declarations (`gen:events`): the meta lives in exactly
 * one place, and the extractor / report / lint read it without running the
 * app. The literal-only shape is what makes that static extraction possible —
 * the `stapel/event-literal-meta` lint (G4) enforces it.
 *
 * The TYPES (`EventDef`, `PropSpec`, `EventProps`, …) live in `@stapel/core` —
 * the `Analytics` seam's typed `track(event, props)` overload is expressed in
 * terms of them (slim-wave §21/S1). This module owns the declaration RUNTIME.
 */

import type {
  EventDef,
  EventDefInput,
  PropSpec,
  PropsSchema,
  ResolveProps,
} from "@stapel/core";

/**
 * Prop-schema builders. Every builder REQUIRES a description (§3.1) — that is
 * the whole point of the typed layer over `track(name, props)`: the meta is
 * unskippable and travels with the definition.
 */
/** A free-text string prop: accepted by `track`, refused by the interaction seam. */
export interface FreeStringSpec extends PropSpec<string> {
  readonly type: "string";
}

/** A closed-set string prop (`prop.oneOf`). */
export interface OneOfSpec<T extends string> extends PropSpec<T> {
  readonly type: "string";
  readonly options: readonly T[];
}

/** An id prop (`prop.id`): a string that must match {@link ID_PATTERN}. */
export interface IdSpec extends PropSpec<string> {
  readonly type: "string";
  readonly pattern: string;
}

/** The pattern of an id prop value: a stable key, never prose. */
export const ID_PATTERN = "^[A-Za-z0-9_-]{1,64}$";

export const prop: {
  /** Free text. Plain `track` only: the interaction seam refuses free strings. */
  string(description: string): FreeStringSpec;
  number(description: string): PropSpec<number>;
  boolean(description: string): PropSpec<boolean>;
  oneOf<const T extends readonly string[]>(
    options: T,
    description: string
  ): OneOfSpec<T[number]>;
  /** An entity id, enum value or slug: `[A-Za-z0-9_-]{1,64}`. */
  id(description: string): IdSpec;
  /**
   * A prop that may be absent: `prop.optional(prop.oneOf([…], "…"))`. An emit
   * omits it instead of inventing a sentinel value.
   */
  optional<S extends PropSpec<unknown>>(spec: S): S & { readonly optional: true };
} = {
  string: (description) => ({ type: "string", description }),
  number: (description) => ({ type: "number", description }),
  boolean: (description) => ({ type: "boolean", description }),
  oneOf: (options, description) => ({ type: "string", description, options }),
  id: (description) => ({ type: "string", description, pattern: ID_PATTERN }),
  optional: (spec) => ({ ...spec, optional: true }),
};

/** The prop names of `P` declared as free text. */
export type FreeTextKeys<P> = {
  [K in keyof P]: P[K] extends { readonly options: readonly string[] }
    ? never
    : P[K] extends { readonly pattern: string }
      ? never
      : P[K] extends { readonly type: "string" }
        ? K
        : never;
}[keyof P];

/**
 * A defined event as `defineEvent` returns it: the core `EventDef` plus a
 * phantom naming its free-text props, so the interaction seam can refuse
 * them at compile time.
 */
export type DefinedEvent<Name extends string, P extends PropsSchema> = EventDef<
  Name,
  ResolveProps<P>
> & {
  /** Phantom: names of free-text props. Never present at runtime. */
  readonly __freeText?: FreeTextKeys<P>;
};

/**
 * Declare a typed event. Returns a plain frozen-shape object (name/description/
 * props/flow) — the same object the static extractor projects into
 * `events.json`, so the runtime registry and the generated registry never
 * diverge. `kind` is reserved (the seam records the interaction kind under it).
 */
export function defineEvent<
  const Name extends string,
  P extends PropsSchema & { readonly kind?: never },
>(input: EventDefInput<Name, P>): DefinedEvent<Name, P> {
  const props: PropsSchema = input.props ?? {};
  if (Object.hasOwn(props, "kind")) {
    throw new Error(`defineEvent "${input.name}": the prop name "kind" is reserved`);
  }
  return {
    name: input.name,
    description: input.description,
    props,
    ...(input.flow !== undefined ? { flow: input.flow } : {}),
  };
}
