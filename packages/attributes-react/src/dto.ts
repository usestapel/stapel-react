/**
 * The `{slug: {type, value}}` envelope — in and out.
 *
 * A composer holds plain values keyed by slug (that is what an editor's
 * `onChange` produces); the wire wants each one tagged with its type, because
 * the server resolves the type handler from the DTO's `type` discriminator.
 * The tag comes from the FEATURE's config, never from the editor: the engine
 * itself overrides whatever the client sent (`dto_data = {**dto_data, 'type':
 * config.type}` — `validation.py`), so a client that guessed differently
 * would be sending a field the server throws away.
 */
import type { FeatureDef, FeaturesDto, FeatureValueDto } from "./types.js";
import { featureType } from "./types.js";
import { FeatureRulesError, evaluateRules } from "./rules.js";
import { undisclosedSlugs } from "./disclosure.js";
import { isBlank } from "./validate.js";
import { FORMATTABLE_TYPES } from "./format.js";
import { resolveValueEditor } from "./registry.js";
import { VOCABULARY_BACKED_TYPES } from "./vocabulary.js";

export interface FeaturesDtoOptions {
  /** The payload the values were read from (what {@link fromFeaturesDto} was
   * given). The visibility rules apply to its entries like to any answer. */
  readonly stored?: FeaturesDto | undefined;
  /** `null` says there is no `VocabularyClient` in scope, so the two
   * vocabulary-backed types cannot be edited here. Absent is unknown, as in
   * `RenderabilityOptions`, and they count as editable. */
  readonly vocabularyClient?: unknown;
}

/** Can this build edit a value of this type at all? A row it cannot is one
 * whose answer nobody here has changed, whatever the form did. */
function editableType(type: string | undefined, options: FeaturesDtoOptions): boolean {
  if (type === undefined) return false;
  if (options.vocabularyClient === null && VOCABULARY_BACKED_TYPES.includes(type)) return false;
  return FORMATTABLE_TYPES.includes(type) || resolveValueEditor(type) !== null;
}

/** A stored entry as the form holds it: what its type's editor reads. */
function formValue(entry: FeatureValueDto): unknown {
  if (entry.type !== "convertible_unit") return entry.value;
  return {
    value: entry.value,
    ...(entry["unit"] === undefined ? {} : { unit: entry["unit"] }),
  };
}

/**
 * Is this row unanswered? {@link isBlank}, and the one blank it cannot see: a
 * `convertible_unit` that holds a unit and no number.
 */
export function isBlankAnswer(
  feature: FeatureDef,
  value: unknown,
  options: FeaturesDtoOptions = {}
): boolean {
  if (isBlank(value)) return true;
  const type = "convertible_unit";
  return (
    typeof value === "object" &&
    (featureType(feature) === type || options.stored?.[feature.slug]?.type === type) &&
    isBlank((value as { value?: unknown }).value)
  );
}

function sameValue(left: unknown, right: unknown): boolean {
  return left === right || JSON.stringify(left) === JSON.stringify(right);
}

/** The stored entry, when this build cannot edit the row and the value is the
 * one it was read as. */
function keptEntry(
  feature: FeatureDef,
  value: unknown,
  options: FeaturesDtoOptions
): FeatureValueDto | undefined {
  const entry = options.stored?.[feature.slug];
  return entry !== undefined &&
    !editableType(featureType(feature), options) &&
    sameValue(formValue(entry), value)
    ? entry
    : undefined;
}

/**
 * Can this row send this answer at all? A row without a `type` has no tag of
 * its own, so it carries only an untouched stored entry. A row nobody can edit
 * carries no {@link isBlankAnswer}.
 */
export function carriesAnswer(
  feature: FeatureDef,
  value: unknown,
  options: FeaturesDtoOptions = {}
): boolean {
  const type = featureType(feature);
  if (!editableType(type, options) && isBlankAnswer(feature, value, options)) return false;
  return type !== undefined || keptEntry(feature, value, options) !== undefined;
}

/** `values` without the answers {@link carriesAnswer} refuses: what is owed is
 * judged by what is sent, not by what the form remembers. */
export function carriedAnswers(
  features: readonly FeatureDef[],
  values: Readonly<Record<string, unknown>>,
  options: FeaturesDtoOptions = {}
): Readonly<Record<string, unknown>> {
  const lost = new Set(
    features
      .filter((one) => !carriesAnswer(one, values[one.slug], options))
      .map((one) => one.slug)
  );
  return Object.fromEntries(Object.entries(values).filter(([slug]) => !lost.has(slug)));
}

/**
 * Values keyed by slug → the `features_draft` payload.
 *
 * The deliberate behaviours:
 *
 *  - An answer to a row this build CANNOT EDIT (no declared type, or a type
 *    with neither a builtin nor a registered editor) goes back exactly as it
 *    came, extra keys included, when `options.stored` carries it and the value is
 *    untouched. The draft write replaces the whole map, so an answer missing
 *    here is an answer deleted.
 *  - Any other answer to a feature with no declared type is DROPPED: it
 *    cannot be tagged, and the server cannot route an untagged row.
 *  - `header` is DROPPED. The engine regenerates a header's DAO from its
 *    config and rejects an answer to one outright.
 *  - A feature the RULES HIDE is DROPPED, even when an answer is held for it.
 *    `normalize_to_dao` drops it server-side ("a hidden field's value is not
 *    part of the declaration"), so sending it would store an answer to a
 *    question that is not being asked — and the two sides would disagree about
 *    what the listing says. The answer stays in the composer's own `values`
 *    map, so unhiding the field brings it back.
 *  - A blank value is DROPPED rather than sent as `null`. "Not answered" and
 *    "answered with nothing" are the same thing to the engine's empty check,
 *    and omitting the key keeps a draft's payload the size of what was
 *    actually filled in.
 *
 * `convertible_unit` is the one type whose editor emits an OBJECT rather than
 * a scalar (`{value, unit}`), because its DTO genuinely carries the unit the
 * number was typed in. Extra keys on that object ride along beside `value`.
 */
export function toFeaturesDto(
  features: readonly FeatureDef[],
  values: Readonly<Record<string, unknown>>,
  options: FeaturesDtoOptions = {}
): FeaturesDto {
  const out: Record<string, FeatureValueDto> = {};
  // A rule set that does not parse is reported as `invalid_rules` by the
  // mirror and drawn as a notice by the fields; a DTO builder is not the place
  // to raise it, so a broken schema simply hides nothing here.
  let hidden: ReadonlySet<string>;
  try {
    hidden = new Set(
      Object.entries(evaluateRules(features, values))
        .filter(([, state]) => !state.visible)
        .map(([slug]) => slug)
    );
  } catch (thrown) {
    if (!(thrown instanceof FeatureRulesError)) throw thrown;
    hidden = new Set<string>();
  }
  // A dependent field whose parent is blank was never on screen (progressive
  // disclosure), so its value — a leftover from before the parent was
  // cleared — is not part of the declaration either.
  const undisclosed = undisclosedSlugs(features, values);
  for (const feature of features) {
    const type = featureType(feature);
    if (type === "header") continue;
    if (hidden.has(feature.slug)) continue;
    if (undisclosed.has(feature.slug)) continue;
    const value = values[feature.slug];
    if (isBlank(value) || !carriesAnswer(feature, value, options)) continue;
    const kept = keptEntry(feature, value, options);
    if (kept !== undefined) {
      out[feature.slug] = kept;
      continue;
    }
    if (type === undefined) continue;
    if (type === "convertible_unit" && value !== null && typeof value === "object") {
      const typed = value as { value?: unknown; unit?: unknown };
      out[feature.slug] = {
        type,
        value: typed.value,
        ...(typed.unit === undefined || typed.unit === null ? {} : { unit: typed.unit }),
      };
      continue;
    }
    out[feature.slug] = { type, value };
  }
  return out;
}

/**
 * The reverse: a `features_draft` payload → the plain `{slug: value}` map a
 * composer's editors read. Round-trips `convertible_unit` back into the
 * `{value, unit}` object its editor holds.
 */
export function fromFeaturesDto(dto: FeaturesDto): Readonly<Record<string, unknown>> {
  return Object.fromEntries(
    Object.entries(dto).map(([slug, entry]) => [slug, formValue(entry)])
  );
}
