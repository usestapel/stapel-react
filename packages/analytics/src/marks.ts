import type { MarkDef } from "@stapel/core";

/**
 * The name grammar shared by events and marks on both stacks:
 * `<area>.<screen or object>[.<part>…].<action>`, three to six lower-case
 * segments. Checked statically by `stapel-events` and the registry.
 */
export const INTERACTION_NAME_RE: RegExp = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2,5}$/;

/** A test id key: a stable business key of the instance (id, enum value, slug). */
export const TEST_ID_KEY_RE: RegExp = /^[A-Za-z0-9_-]{1,64}$/;

/** The key of one instance of a declared element. */
export type TestIdKey = string | number;

/**
 * Declare a mark: an identity that tags an element and records nothing (a
 * landmark a test reads, a flow-step control, an element under a closed
 * opt-out). Literal arguments only, like `defineEvent`: the `stapel-events`
 * extractor projects marks statically.
 */
export function defineMark<const Name extends string>(input: {
  readonly name: Name;
  readonly description: string;
}): MarkDef<Name> {
  return { name: input.name, description: input.description, kind: "mark" };
}

/**
 * The test id of a declaration: `name`, or `name#key` for one instance. A key
 * outside {@link TEST_ID_KEY_RE} throws — the seam calls this only while test
 * ids are on, so a production build never pays for or trips on it.
 */
export function testId(def: { readonly name: string }, key?: TestIdKey): string {
  if (key === undefined) return def.name;
  const text = String(key);
  if (!TEST_ID_KEY_RE.test(text)) {
    throw new Error(
      `stapel test id: key ${JSON.stringify(text)} of "${def.name}" must match ${TEST_ID_KEY_RE.source}`
    );
  }
  return `${def.name}#${text}`;
}

/**
 * The seam's test id: like {@link testId}, but never throws. A key outside
 * {@link TEST_ID_KEY_RE} is sanitized (other characters become `_`, cut to
 * 64) and reported through `onInvalid`, so a render never fails on an odd key.
 */
export function safeTestId(
  def: { readonly name: string },
  key: TestIdKey | undefined,
  onInvalid: (message: string) => void
): string {
  if (key === undefined) return def.name;
  const text = String(key);
  if (TEST_ID_KEY_RE.test(text)) return `${def.name}#${text}`;
  const clean = text.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64) || "_";
  onInvalid(
    `stapel test id: key ${JSON.stringify(text)} of "${def.name}" must match ${TEST_ID_KEY_RE.source}; used "${clean}"`
  );
  return `${def.name}#${clean}`;
}
