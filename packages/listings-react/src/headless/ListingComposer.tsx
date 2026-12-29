import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import {
  actionAvailable,
  actionBlocked,
  errorStatus,
  firstBlock,
  loadFailed,
  loadLoading,
  loadReady,
  useT,
} from "@stapel/core";
import type { ActionAvailability, FlowError, LoadState } from "@stapel/core";
import type {
  FeatureChangeSource,
  FeatureDef,
  FeaturesDto,
} from "@stapel/attributes-react";
import {
  blockingUndrawableFeatures,
  carriedAnswers,
  featureName,
  fromFeaturesDto,
  initialFeatureValues,
  isBlank,
  toFeaturesDto,
  unsupportedTypes,
  useVocabularyClient,
} from "@stapel/attributes-react";
import type {
  ListingDetail as ListingDetailData,
  ListingDraft,
  PublishResponse,
} from "../api/types.js";
import { useListingsRuntime } from "../model/context.js";
import { useListing, useListingDraft } from "../model/queries.js";
import {
  useCreateDraft,
  usePublishListing,
  useSaveDraft,
} from "../model/mutations.js";
import {
  CLEARED_FIELDS_META_KEY,
  clearedFieldsFromMeta,
  clearedTwinFields,
  createDraftBody,
  draftPatchFromValues,
  draftValuesFromDetail,
  draftValuesFromWire,
  draftValuesOverPublished,
  droppedFeatureSlugs,
  emptyDraftValues,
} from "../model/draft.js";
import type {
  ListingDraftValues,
  ListingLocation,
  TwinField,
} from "../model/draft.js";
import { asFeatureDaoList } from "../model/features.js";
import { featuresDtoFromDaoList } from "../model/features.js";
import {
  imageValueKey,
  invalidListingImages,
  isSendableImage,
} from "../model/imageRefs.js";
import {
  IMAGES_FIELD,
  LISTING_FIELD_ORDER,
  envelopeFieldErrors,
  mirrorDraft,
  publishRefusal,
} from "../model/validation.js";
import type { PublishRefusal } from "../model/validation.js";
import { LISTINGS_I18N_KEYS } from "../i18n/keys.js";
import { useMandateGate } from "./useMandateGate.js";

/**
 * The submission flow — the pair's long pole, and the place four contracts
 * meet: the draft twin (listings), the value editors (attributes), the upload
 * queue (cdn) and the category schema (categories).
 *
 * ── The steps, and why they are not a `@flow_step` funnel ──────────────────
 *
 *     create the draft row → save into it → pick a category → publish
 *
 * The server does not sequence these (see `flows/registry.ts`). What DOES
 * sequence them is here, and its stages are named so analytics can follow the
 * funnel without the backend having declared one.
 *
 * The row comes FIRST, and the category is a field saved into it like any
 * other. That is not a preference: `category_id` is nullable on the draft half
 * (stapel-listings 0.21.4) precisely so an id exists before the form is
 * answerable, and everything addressed by that id — a background analysis of
 * the first photo, an upload filed against the draft, a link back into an
 * unfinished submission — cannot start until it does (D261). The category is
 * mandatory to PUBLISH and nowhere earlier; the server says the same thing,
 * refusing a publish with `publish_validation_failed` naming `category_id`.
 *
 * ── The three seams, and why none of them is an import ─────────────────────
 *
 * `@stapel/listings-react`, `@stapel/cdn-react` and `@stapel/categories-react`
 * are all L2 pairs, and L2 pairs never import each other (the monorepo README
 * states the direction). So:
 *
 *  - **the category schema** arrives as `features` — a plain
 *    `readonly FeatureDef[]`. The container gets it from
 *    `@stapel/categories-react`'s `useCategoryFeatures`;
 *  - **the gallery** arrives as {@link ListingImagesBag} — two members,
 *    satisfied STRUCTURALLY by `useUploadQueue()`'s bag from
 *    `@stapel/cdn-react`. `bag.refs` IS the value of `images_draft` (same
 *    order, first tile is the cover) and `bag.settled` is the submit gate
 *    that stops a publish while photos are in flight. That pair wrote its bag
 *    to this contract on purpose (its §13.6 note 9);
 *  - **the value editors** come from `@stapel/attributes-react`, which is L0
 *    and therefore a legitimate dependency. Only `editorTypes` crosses back:
 *    the headless half must judge renderability without importing a skin, so
 *    the skin's `BUILTIN_VALUE_EDITOR_TYPES` is passed IN.
 *
 * ── Reopening a draft, before and after stapel-listings 0.21.1 ─────────────
 *
 * `GET /{pk}/` serializes the PUBLISHED fields only (`ListingDetailSerializer`)
 * and, before 0.21.1, `ListingDraftSerializer` appeared only as the RESPONSE
 * of create / save-draft — no read returned the `*_draft` twin at all. So a
 * draft abandoned and reopened came back empty, and a live listing's edit
 * seeded from the published half instead (`draftValuesFromDetail`), which is
 * what the person could actually see but not necessarily what they had last
 * typed and not yet republished.
 *
 * 0.21.1 added the owner-only `GET /{pk}/draft/`, the exact `save-draft`
 * response shape. The seeding effect tries it first (`draftValuesFromWire`)
 * for every reopened listing, live or not. A successful read is not a written
 * twin, though: a column nobody wrote answers its empty default, so each empty
 * twin field falls back to its published value (`draftValuesOverPublished`)
 * unless the draft records that it was cleared. When the read 404s — the
 * backend predates the route — the whole form is seeded from the published
 * half; any other failure leaves the form unseeded and unsaveable, because the
 * row may hold edits this composer has not seen. `draftNotReadable`
 * narrows to exactly that fallback case: the draft read failed AND the
 * published half is empty too, so there is truly nothing to show.
 */

/** The two members of `@stapel/cdn-react`'s upload bag this composer needs.
 * Declared structurally so the dependency stays a wiring decision. */
export interface ListingImagesBag {
  /** Settled CDN references in display order — the value of `images_draft`.
   * On an edit, start the queue holding the listing's photos (README, "Editing
   * a listing"). A bag that has never held a reference is read as one the host
   * did not fill, and the row's own photos are kept. */
  readonly refs: readonly string[];
  /** Available when every pick has a reference; blocked WITH the reason
   * (still uploading / one failed) otherwise. */
  readonly settled: ActionAvailability;
}

/**
 * Where the submission has got to. Named so a funnel can be measured.
 *
 * `choosing_category` says the category is not chosen yet and NOTHING about
 * whether the row exists — since D261 the draft is created by the first save,
 * category or no category, so `bag.listingId` can be a real id at this stage.
 * A surface that needs "is there a row" must read `listingId`; reading it off
 * the stage is what made a draft-addressed job wait for a step it did not
 * depend on.
 */
export type ComposeStage =
  | "choosing_category"
  | "editing"
  | "saving"
  | "publishing"
  | "published";

/** What a successful publish turned out to be — the 0.5.0 distinction, taken
 * from the server's own answer rather than guessed from what we sent. */
export type PublishOutcome = "submitted_for_review" | "live_edit_under_review";

export interface UseListingComposerOptions {
  /** An existing listing to edit. Absent: a new one, whose row is created on
   * the first save. */
  readonly listingId?: number;
  /** The chosen category's features. Empty while none is chosen. */
  readonly features: readonly FeatureDef[];
  /** The schema read is in flight. Blocks the submit with its own reason —
   * publishing against a half-known schema is how a mandatory attribute gets
   * skipped. */
  readonly featuresLoading?: boolean;
  /** The schema read failed. Same block, different sentence. */
  readonly featuresError?: unknown;
  /** Value types the rendering half can draw — pass
   * `BUILTIN_VALUE_EDITOR_TYPES` from `@stapel/attributes-react/default`. */
  readonly editorTypes?: readonly string[];
  /**
   * The language a NEW draft is written in — the composer's own UI locale, in
   * practice (`useI18n().locale`).
   *
   * `Listing.language` is sent on every save and was never settable: a blank
   * value let the server's deployment default decide, so a Spanish seller's
   * listing was filed as Russian because that is what the storefront defaults
   * to. Seeding it from the locale the form is being READ in is the only
   * honest guess a library can make, and a host that knows better passes
   * `initialValues.language`, which still wins.
   */
  readonly language?: string;
  /** The upload queue. Absent: no gallery, and `images` is set through
   * `setValue` by whatever the host uses instead. */
  readonly images?: ListingImagesBag;
  /**
   * The chosen category, when the CONTAINER owns that state.
   *
   * The category is the one value the composer cannot own alone: the picker
   * lives in `@stapel/categories-react` and the schema read
   * (`useCategoryFeatures(id)`) that fills `features` is keyed by it, so the
   * container holds it either way. Passing it here makes this hook controlled
   * on that field — `values.categoryId` mirrors it, and `setCategory` reports
   * upwards instead of writing local state that would then disagree with the
   * schema on screen.
   *
   * Absent: uncontrolled, exactly as before.
   */
  readonly category?: string;
  /** Called by `setCategory`, whether or not `category` is controlled. This is
   * how a container learns which category to read the schema for. */
  readonly onCategoryChange?: (categoryId: string) => void;
  /** Seed for a brand-new draft (a category preselected from the URL, say). */
  readonly initialValues?: Partial<ListingDraftValues>;
  /**
   * Every answer to a category feature, and WHO wrote it.
   *
   * The composer records provenance for itself ({@link
   * ListingComposerBag.featureSources}); this is the same fact pushed to a
   * host that keeps its own ledger — the storefront deciding whether a
   * generated suggestion may overwrite a field, say. It fires on every
   * `setFeature`, including the ones nobody chose (`"cascade"`, `"bake"`).
   */
  onFeatureChange?: (
    slug: string,
    value: unknown,
    source: FeatureChangeSource
  ) => void;
  onDraftCreated?: (draft: ListingDraft) => void;
  /**
   * The host handed over photo values that are not CDN references. They are
   * not sent, and neither is the rest of the gallery, so the row keeps the
   * photos it has; the photos field says so to the person. Called once per
   * distinct set of bad values, with the values themselves.
   */
  onInvalidImages?: (values: readonly unknown[]) => void;
  onPublished?: (response: PublishResponse, outcome: PublishOutcome) => void;
}

export interface ListingComposerBag {
  readonly stage: ComposeStage;
  readonly listingId: number | undefined;
  readonly values: ListingDraftValues;
  /** The listing being edited, when there is one. `loading` until it lands —
  a composer must not let someone publish over a listing it has not read. */
  readonly listingState: LoadState<ListingDetailData> | undefined;
  /** Editing something already PUBLISHED: the submit becomes "send changes",
   * and the listing stays visible throughout. */
  readonly isLiveEdit: boolean;
  /** The reopened draft came back empty because no read returns the draft
   * twin — see this module's header. */
  readonly draftNotReadable: boolean;

  setValue<K extends keyof ListingDraftValues>(
    key: K,
    value: ListingDraftValues[K]
  ): void;
  setLocation(location: ListingLocation): void;
  /**
   * Answer one category feature — and say WHO answered it.
   *
   * `source` is the third argument `<FeatureFields onChange>` has emitted
   * since `@stapel/attributes-react` 0.16.4, and it was being dropped on the
   * floor here: this bag's setter took two arguments, so the rendering half's
   * own write-backs — a dependent field RESET because its parent moved
   * (`"cascade"`) and a value the narrowed config left as the only possible
   * one (`"bake"`) — arrived indistinguishable from a person typing. A host
   * recording provenance stamped the reset as the seller's answer and locked
   * a field holding nothing.
   *
   * Optional, and `"user"` when omitted: a two-argument caller keeps
   * compiling and keeps meaning what it meant.
   */
  setFeature(slug: string, value: unknown, source?: FeatureChangeSource): void;
  /**
   * Who wrote each feature answer, keyed by slug — `"user"`, `"cascade"` or
   * `"bake"`, and absent for an answer that arrived with the draft or from
   * the catalogue's own default rather than through {@link setFeature}.
   *
   * Pruned with the values themselves when a category change drops a slug, so
   * a slug that comes back later comes back unattributed.
   */
  readonly featureSources: Readonly<Record<string, FeatureChangeSource>>;
  /**
   * Changing category keeps the answers the new schema also asks for.
   *
   * An answer the new schema will not carry is not lost: it is SHELVED, and
   * a later schema that asks for it again (switching «new» back to «used»,
   * say) gets it back — value and provenance — wherever the form has no
   * answer of its own for it by then.
   *
   * `quiet: true` is a switch the person should not be told about — a
   * partition side (new/used, sell/rent) whose one-sided fields come and go
   * with it. The drop still happens and is still shelved; it is simply not
   * reported in {@link droppedOnCategoryChange}.
   */
  setCategory(categoryId: string, options?: { readonly quiet?: boolean }): void;
  /** Slugs cleared by the last (non-quiet) category change — named, not
   * silently lost. */
  readonly droppedOnCategoryChange: readonly string[];

  /** The client mirror, always current. */
  readonly mirror: Readonly<Record<string, FlowError>>;
  /** What a control should actually show: the mirror once the person has
   * tried to submit, overlaid by the server's verdict when there is one. */
  readonly fieldErrors: Readonly<Record<string, FlowError>>;
  /** The server's last publish refusal, unrouted, for a summary line. */
  readonly refusal: PublishRefusal | undefined;
  /**
   * The first field the mirror is refusing, in the order the form asks for it
   * (`LISTING_FIELD_ORDER`, then the category's features in schema order), or
   * `undefined` when nothing is refused.
   *
   * The publish gate can say "10 required details are still empty" while not
   * one of them is on screen — on a phone the attribute region starts nearly
   * two viewports below the fold — and a count with nowhere to go is a dead
   * end. This is what a skin's "take me there" control aims at.
   */
  readonly firstUnsatisfied: string | undefined;
  /** Value types this build cannot draw — the fact, from attributes-react.
   * Not a verdict: their stored answers go back untouched, and
   * {@link undrawableBlocking} names the rows that hold the publish. */
  readonly unsupported: readonly string[];
  /** The rows nothing here can draw that owe an answer (or whose rules
   * do not parse) — why this listing cannot be published from here. */
  readonly undrawableBlocking?: readonly FeatureDef[];
  /** Photo values that are not CDN references — see `onInvalidImages`. */
  readonly invalidImages?: readonly unknown[];
  /**
   * The person's way out of {@link invalidImages}: go on without those values.
   * They are left out and nothing else changes: a photo that left the host's
   * bag stays removed, and an edited listing whose photos the bag has never
   * held keeps them. Without a bag the values go from `values.images`. The
   * host's own bag is not touched.
   */
  readonly discardInvalidImages?: () => void;

  readonly saveGate: ActionAvailability;
  readonly publishGate: ActionAvailability;
  save(): void;
  /**
   * Save once the state written in this same handler has landed.
   *
   * `save()` closes over the values of the render it was created in, so a
   * picker doing `setLocation(place); save()` in one click saved the draft as
   * it was BEFORE the place was chosen — the plain fields never hit this
   * because a blur is always a separate tick from the keystroke. A picker has
   * no blur: choosing a suggestion IS the commit, so it needs a save that runs
   * after the write it belongs to.
   */
  saveSoon(): void;
  publish(): void;
  readonly saving: boolean;
  readonly publishing: boolean;
  readonly saved: boolean;
  readonly saveError: unknown;
  readonly outcome: PublishOutcome | undefined;
}

const NOTHING_LEFT_OUT: ReadonlySet<string> = new Set();

/** The entries the row holds since the form was seeded; `undefined` is one a
 * save removed. */
type SavedEntries = Readonly<Record<string, FeaturesDto[string] | undefined>>;

function readsAs(entry: FeaturesDto[string] | undefined, value: unknown): boolean {
  return (
    entry !== undefined &&
    JSON.stringify(fromFeaturesDto({ entry })["entry"]) === JSON.stringify(value)
  );
}

/**
 * `values` with {@link SavedEntries} in `storedFeatures`; the same object when
 * nothing differs. The saved entry wins, unless the answer held (in the form
 * or on the shelf) reads as the older one: a row without a type can send that
 * answer only with the entry it was read from.
 */
function withSavedEntries(
  values: ListingDraftValues,
  entries: SavedEntries,
  shelved: Readonly<Record<string, unknown>>
): ListingDraftValues {
  const before = values.storedFeatures ?? {};
  const next: Record<string, FeaturesDto[string]> = {};
  for (const [slug, saved] of Object.entries({ ...before, ...entries })) {
    const held = values.features[slug] ?? shelved[slug];
    const entry = readsAs(before[slug], held) ? before[slug] : saved;
    if (entry !== undefined) next[slug] = entry;
  }
  return JSON.stringify(next) === JSON.stringify(before)
    ? values
    : { ...values, storedFeatures: next };
}

export function useListingComposer(
  options: UseListingComposerOptions
): ListingComposerBag {
  const runtime = useListingsRuntime();
  const mandate = useMandateGate();

  const [listingId, setListingId] = useState<number | undefined>(
    options.listingId
  );
  const [values, setValues] = useState<ListingDraftValues>(() => ({
    ...emptyDraftValues({
      currency: runtime.currency,
      ...(options.language !== undefined ? { language: options.language } : {}),
    }),
    ...options.initialValues,
  }));
  const [showErrors, setShowErrors] = useState(false);
  const [dropped, setDropped] = useState<readonly string[]>([]);
  /** Answers a schema switch dropped, kept for a later schema that asks for
   * them again — see `setCategory`. */
  const shelf = useRef<{
    values: Record<string, unknown>;
    sources: Record<string, FeatureChangeSource>;
  }>({ values: {}, sources: {} });
  /** Kept out of `values`, whose identity a save must not change: a host may
   * save in an effect on it. It matters only to a changed answer or another
   * schema, and both bring it in. */
  const savedEntries = useRef<SavedEntries>({});
  /** The pending switch was asked for with `quiet: true`. */
  const quietSwitch = useRef(false);
  /** The committed answers and their authors, for the schema effect to plan
   * against without reading them inside a state updater. */
  const latestValues = useRef(values);
  latestValues.current = values;
  const [featureSources, setFeatureSources] = useState<
    Readonly<Record<string, FeatureChangeSource>>
  >({});
  const featureSourcesRef = useRef(featureSources);
  featureSourcesRef.current = featureSources;
  const [refusal, setRefusal] = useState<PublishRefusal | undefined>(undefined);
  const [outcome, setOutcome] = useState<PublishOutcome | undefined>(undefined);
  const [saved, setSaved] = useState(false);
  // A counter rather than a boolean: two picks in a row are two saves, and a
  // boolean that was already `true` would swallow the second.
  const [saveRequest, setSaveRequest] = useState(0);

  // A feature's name is a key or a literal; the publish gate names features.
  const t = useT();
  const existing = useListing(options.listingId);
  const listingDraft = useListingDraft(options.listingId);
  const createDraft = useCreateDraft();
  const saveDraft = useSaveDraft();
  const publishListing = usePublishListing();

  // Seed once from the listing being edited. `seeded` is a ref rather than a
  // dependency guard because re-seeding on a refetch would throw away
  // everything typed since — a background invalidation must never rewrite a
  // form somebody is in the middle of.
  //
  // The draft-twin read (`GET {id}/draft/`, 0.21.1) wins field by field; a
  // twin field that is empty and not recorded as cleared shows the published
  // value. A 404 leaves the published half alone; any other failure seeds
  // nothing, since the published half could then be saved over edits the row
  // still holds. Waiting for `listingDraft` to settle too (not only `existing`)
  // is what stops a live listing with unpublished edits from flashing its
  // published content before the true draft lands.
  const seeded = useRef(false);
  // The same fact as state: until it is true the form holds blanks nobody
  // typed, and the save gate must say so.
  const [seedLanded, setSeedLanded] = useState(options.listingId === undefined);
  /** The cleared-field list the row holds, so a save restates it only when it
   * changed. */
  const storedCleared = useRef<readonly TwinField[]>([]);
  const publishedValues = useMemo(
    () =>
      existing.data === undefined
        ? undefined
        : draftValuesFromDetail(
            existing.data,
            featuresDtoFromDaoList(
              asFeatureDaoList(existing.data.features)
            ) as FeaturesDto,
            { currency: runtime.currency }
          ),
    [existing.data, runtime.currency]
  );
  const draftFailed =
    listingDraft.status === "error" && errorStatus(listingDraft.error) !== 404;
  useEffect(() => {
    if (seeded.current) return;
    const detail = existing.data;
    if (detail === undefined || publishedValues === undefined) return;
    if (listingDraft.status === "pending" || draftFailed) return;
    seeded.current = true;
    setSeedLanded(true);
    setListingId(detail.id);
    if (listingDraft.status !== "success") {
      setValues(publishedValues);
      return;
    }
    storedCleared.current = clearedFieldsFromMeta(listingDraft.data.draft_meta);
    setValues(
      draftValuesOverPublished(
        draftValuesFromWire(listingDraft.data, { currency: runtime.currency }),
        publishedValues,
        storedCleared.current
      )
    );
  }, [
    existing.data,
    publishedValues,
    draftFailed,
    listingDraft.status,
    listingDraft.data,
    runtime.currency,
  ]);

  // Pruning and SEEDING both run on the SCHEMA arriving, one render after the
  // category changed: `setCategory` cannot prune against features it has not
  // been handed. Gated on the schema being settled, because acting on a
  // half-loaded (or previous) category's features would delete answers that
  // are perfectly valid for the one now chosen.
  //
  // The effect fires once per feature SET (its deps are the set and the
  // settled flag), so a default seeded here is not re-seeded over an answer
  // the person then cleared.
  const schemaSettled =
    options.featuresLoading !== true && options.featuresError === undefined;
  const { features } = options;
  /**
   * WHICH SCHEMA THIS IS, by its content and not by its identity (D455).
   *
   * Hosts hand `features` as a fresh array on most renders — the storefront's
   * comes out of a query mapper — so array identity says "a render happened",
   * never "the questions changed". The value judge below may only run on the
   * second, and this is how the two are told apart.
   */
  const schemaKey = useMemo(
    () =>
      features
        .map((feature) => `${feature.slug}:${JSON.stringify(feature.config ?? null)}`)
        .join("|"),
    [features]
  );
  /** The schema the values were last judged against — `null` until the first
   * one settles. */
  const judgedSchema = useRef<string | null>(null);
  useEffect(() => {
    if (!schemaSettled || features.length === 0) return;
    /* A DIFFERENT SCHEMA, not merely a different render.
     *
     * `false` on the very first settle, which is a REOPEN and not a switch:
     * the answers came back from the server that stored them, and re-judging
     * them against the catalogue as it stands today would silently delete a
     * draft's contents on the way in. */
    const switched = judgedSchema.current !== null && judgedSchema.current !== schemaKey;
    judgedSchema.current = schemaKey;
    const quiet = quietSwitch.current;
    if (switched) quietSwitch.current = false;
    // Planned against the COMMITTED answers, outside the state updater, so the
    // shelf (a ref) is written exactly once — an updater may run twice.
    const known = switched
      ? withSavedEntries(latestValues.current, savedEntries.current, shelf.current.values)
      : latestValues.current;
    const { features: current, storedFeatures } = known;
    /* On a SWITCH, `gone` is "what this schema will not carry": since 0.30.2
       that includes an answer whose slug survives but whose VALUE this
       category refuses — two leaves both declaring `color` differ in the
       options behind it (D455). Otherwise it stays the older, narrower
       question — "which slugs is this schema not asking about?" — because
       within ONE category a value the mirror refuses is a person typing, and
       deleting that is the composer editing them mid-sentence. */
    const gone = switched
      ? droppedFeatureSlugs(current, features, storedFeatures)
      : Object.keys(current)
          .filter((slug) => !features.some((feature) => feature.slug === slug))
          .sort();
    const answered = (slug: string): boolean =>
      current[slug] !== undefined && !gone.includes(slug);
    // Back off the SHELF: an answer an earlier switch dropped, which this
    // schema asks for again and nobody has answered since. Judged by the same
    // retention rule, so a value this schema refuses stays shelved.
    const restored: Record<string, unknown> = {};
    if (switched) {
      const shelved = Object.fromEntries(
        Object.entries(shelf.current.values).filter(
          ([slug]) => !answered(slug) && features.some((one) => one.slug === slug)
        )
      );
      const refused = new Set(droppedFeatureSlugs(shelved, features, storedFeatures));
      for (const [slug, value] of Object.entries(shelved)) {
        if (!refused.has(slug)) restored[slug] = value;
      }
    }
    // `FeatureDef.default` (and the type's own default) is what the CATALOGUE
    // says a blank form opens with — a `select` option flagged `default`, a
    // preset date. It is applied ONLY where the draft has no answer: a
    // reopened listing, or anything typed before the schema landed, outranks
    // a default, because a default is a suggestion and an answer is not.
    const seeded: Record<string, unknown> = {};
    for (const [slug, value] of Object.entries(initialFeatureValues(features))) {
      if (!answered(slug) && restored[slug] === undefined) seeded[slug] = value;
    }
    const back = Object.keys(restored);
    if (
      known === latestValues.current &&
      gone.length === 0 &&
      back.length === 0 &&
      Object.keys(seeded).length === 0
    ) {
      return;
    }
    const { values: shelvedValues, sources: shelvedSources } = shelf.current;
    // The shelf: what leaves goes on it (switches only — a reopen's pruning
    // is the catalogue moving on, not a person's answer to come back to);
    // what comes back comes off it.
    const nextShelf = {
      values: Object.fromEntries(
        Object.entries(shelf.current.values).filter(([slug]) => !back.includes(slug))
      ),
      sources: Object.fromEntries(
        Object.entries(shelf.current.sources).filter(([slug]) => !back.includes(slug))
      ),
    };
    if (switched) {
      for (const slug of gone) {
        if (current[slug] !== undefined) nextShelf.values[slug] = current[slug];
        const source = featureSourcesRef.current[slug];
        if (source !== undefined) nextShelf.sources[slug] = source;
      }
    }
    shelf.current = nextShelf;

    setValues((prior) => {
      const kept = Object.fromEntries(
        Object.entries(prior.features).filter(([slug]) => !gone.includes(slug))
      );
      const additions: Record<string, unknown> = {};
      for (const [slug, value] of Object.entries({ ...restored, ...seeded })) {
        if (kept[slug] === undefined) additions[slug] = value;
      }
      return {
        ...withSavedEntries(prior, savedEntries.current, shelvedValues),
        features: { ...kept, ...additions },
      };
    });
    if (gone.length > 0 || back.length > 0) {
      // The provenance goes with the value it is about. Left behind, a slug
      // the new category happens to ask for again would come back already
      // stamped as somebody's answer; brought back, it keeps whose it was.
      setFeatureSources((sources) => {
        const next: Record<string, FeatureChangeSource> = Object.fromEntries(
          Object.entries(sources).filter(([slug]) => !gone.includes(slug))
        );
        for (const slug of back) {
          const source = shelvedSources[slug];
          if (source !== undefined) next[slug] = source;
        }
        return next;
      });
    }
    if (gone.length > 0 && !quiet) setDropped(gone);
  }, [schemaSettled, features, schemaKey]);

  // The gallery is the upload bag's, whenever there is one: two sources of
  // truth for the same list is how a publish sends photos the person removed.
  //
  // Except on an edit whose bag has never held a photo the listing could carry:
  // that is a queue the host did not start with the listing's photos, not a
  // person removing them, and its empty list would delete the gallery.
  const bagRefs = options.images?.refs;
  const { images: ownImages, storedImages } = values;
  const bagHeldPhotos = useRef(false);
  /** What the bag held before the listing's own photos were known. */
  const heldBeforeSeed = useRef<ReadonlySet<unknown>>(new Set());
  const [leftOut, setLeftOut] = useState<ReadonlySet<string>>(NOTHING_LEFT_OUT);
  const images = useMemo(() => {
    const held = storedImages ?? [];
    const sendable = (one: unknown): boolean => isSendableImage(one, held);
    if (!seedLanded) heldBeforeSeed.current = new Set([...heldBeforeSeed.current, ...(bagRefs ?? [])]);
    if ([...(bagRefs ?? []), ...heldBeforeSeed.current].some(sendable)) bagHeldPhotos.current = true;
    // Until the listing is in the form nothing is known about what it holds.
    const goesOn = (one: unknown): boolean => sendable(one) || !leftOut.has(imageValueKey(one));
    const without = (list: readonly string[]): readonly string[] =>
      seedLanded && !list.every(goesOn) ? list.filter(goesOn) : list;
    // A bag left empty by a discard is read like any other empty bag: what it
    // held before was removed by the person and does not come back.
    const offered = bagRefs === undefined ? undefined : without(bagRefs);
    return offered === undefined ||
      (options.listingId !== undefined && offered.length === 0 && !bagHeldPhotos.current)
      ? without(ownImages)
      : offered;
  }, [bagRefs, leftOut, options.listingId, ownImages, storedImages, seedLanded]);
  // Same rule for the category when the container holds it: the schema on
  // screen is read for the container's id, so a local copy that drifted from
  // it would ask one category's questions and file the listing under another.
  const controlledCategory = options.category;
  const effectiveValues: ListingDraftValues = useMemo(
    () => ({
      ...values,
      images,
      ...(controlledCategory !== undefined
        ? { categoryId: controlledCategory }
        : {}),
    }),
    [values, images, controlledCategory]
  );

  // What the listing holds is not known yet, so no photo is judged by it.
  const judgedValues = useMemo(
    () => (seedLanded ? effectiveValues : { ...effectiveValues, storedImages: images }),
    [seedLanded, effectiveValues, images]
  );

  const featuresDto = useMemo(
    () =>
      toFeaturesDto(options.features, effectiveValues.features, {
        stored: effectiveValues.storedFeatures,
      }),
    [options.features, effectiveValues.features, effectiveValues.storedFeatures]
  );

  const mirror = useMemo(
    () =>
      mirrorDraft(
        judgedValues,
        options.features,
        featuresDto,
        runtime.limits
      ),
    [judgedValues, options.features, featuresDto, runtime.limits]
  );

  // A `ref_select` whose vocabulary source the host never wired up is exactly
  // as undrawable as a type with no editor: the control renders and cannot be
  // answered. It therefore reaches the publish gate through the SAME channel
  // (`unsupportedTypes`) rather than a second one — one fact, one sentence.
  // Read from context, so a host wires `VocabularyClientProvider` once around
  // the composer and nothing else changes.
  const vocabularyClient = useVocabularyClient();
  const unsupported = useMemo(
    () => unsupportedTypes(options.features, options.editorTypes ?? [], { vocabularyClient }),
    [options.features, options.editorTypes, vocabularyClient]
  );

  const undrawableBlocking = useMemo(
    () =>
      blockingUndrawableFeatures(options.features, options.editorTypes ?? [], {
        vocabularyClient,
        answers: carriedAnswers(options.features, effectiveValues.features, {
          stored: effectiveValues.storedFeatures,
        }),
      }),
    [
      options.features,
      options.editorTypes,
      vocabularyClient,
      effectiveValues.features,
      effectiveValues.storedFeatures,
    ]
  );

  const invalidImages = useMemo(() => invalidListingImages(judgedValues), [judgedValues]);
  // Keyed by content: the gallery bag is a fresh object on most renders.
  const invalidImagesKey = invalidImages.map(imageValueKey).join("\n");
  const discardInvalidImages = useCallback((): void => {
    setLeftOut((before) => new Set([...before, ...invalidImages.map(imageValueKey)]));
  }, [invalidImages]);
  const reportInvalidImages = useRef<() => void>(() => undefined);
  reportInvalidImages.current = () => options.onInvalidImages?.(invalidImages);
  useEffect(() => {
    if (invalidImagesKey.length > 0) reportInvalidImages.current();
  }, [invalidImagesKey]);

  const isLiveEdit = existing.data?.status === "published";
  // Narrowed to the fallback case: the draft-twin read did not land (see the
  // seeding effect above), and the published half is empty too, so there is
  // truly nothing to show. A build on stapel-listings 0.21.1+ only reaches
  // this when the row has genuinely never been saved into.
  const draftNotReadable =
    existing.data !== undefined &&
    existing.data.status !== "published" &&
    listingDraft.status !== "success" &&
    (existing.data.title ?? "").length === 0 &&
    (existing.data.description ?? "").length === 0;

  // A save-draft/create 400 names its field in the envelope rather than in a
  // batch, so it takes the other door onto the same routing table. Without it
  // the composer painted a banner and left every control clean — the person
  // was told something was wrong and not what (blocker C2).
  const saveThrown: unknown = saveDraft.error ?? createDraft.error;
  const fieldErrors: Readonly<Record<string, FlowError>> = useMemo(() => {
    // A photo that will not be sent is said at once, not on the submit: every
    // save until then leaves the gallery out.
    const photos = mirror[IMAGES_FIELD];
    const shown = showErrors
      ? mirror
      : invalidImages.length > 0 && photos !== undefined
        ? { [IMAGES_FIELD]: photos }
        : {};
    const routed =
      refusal?.kind === "invalid_draft"
        ? refusal.fieldErrors
        : refusal?.kind === "error"
          ? envelopeFieldErrors(refusal.error)
          : {};
    return { ...shown, ...envelopeFieldErrors(saveThrown), ...routed };
  }, [showErrors, mirror, refusal, saveThrown, invalidImages]);

  // The order is the FORM's, not the record's — see `LISTING_FIELD_ORDER`.
  // A key in neither list (a server field with no control of its own) is still
  // named rather than dropped: something is refusing, and saying which is
  // better than saying nothing.
  const firstUnsatisfied: string | undefined = useMemo(() => {
    const refused = mirror;
    for (const field of LISTING_FIELD_ORDER) {
      if (refused[field] !== undefined) return field;
    }
    for (const feature of options.features) {
      if (refused[feature.slug] !== undefined) return feature.slug;
    }
    // A rule set that does not parse is refused under no field of the form;
    // the row it belongs to is where to look.
    return undrawableBlocking[0]?.slug ?? Object.keys(refused)[0];
  }, [mirror, options.features, undrawableBlocking]);

  const listingState: LoadState<ListingDetailData> | undefined =
    options.listingId === undefined
      ? undefined
      : existing.status === "error"
        ? loadFailed(existing.error)
        : existing.data !== undefined
          ? loadReady(existing.data)
          : loadLoading();

  const busy = createDraft.isPending || saveDraft.isPending;

  const schemaGate: ActionAvailability =
    options.featuresError !== undefined
      ? actionBlocked(LISTINGS_I18N_KEYS.composeBlockedDetailsUnavailable)
      : options.featuresLoading === true
        ? actionBlocked(LISTINGS_I18N_KEYS.composeDetailsLoading)
        : actionAvailable();

  const categoryGate: ActionAvailability =
    effectiveValues.categoryId.length > 0
      ? actionAvailable()
      : actionBlocked(LISTINGS_I18N_KEYS.composeBlockedNoCategory);

  const busyGate: ActionAvailability = busy
    ? actionBlocked(LISTINGS_I18N_KEYS.composeBlockedBusy)
    : actionAvailable();

  // NO `categoryGate` here (D261). A draft is allowed to exist without a
  // category — stapel-listings 0.21.4 made `category_id` nullable on the draft
  // half and `save-draft` accepts a body without one — and holding the SAVE
  // until a category was picked meant the row did not exist during the step
  // before it. Everything addressed BY the draft id (an analysis job handed
  // the id, an upload filed against it, a resumable link) therefore had no id
  // to be addressed by, and the work never started. The category is still
  // mandatory to PUBLISH, which is the gate below and the server's own
  // `publish_validation_failed`.
  //
  // What DOES hold it is a listing whose values have not reached the form: the
  // body would claim every field empty and wipe the row's draft.
  const seedGate: ActionAvailability = seedLanded
    ? actionAvailable()
    : actionBlocked(
        existing.status === "error" || draftFailed
          ? LISTINGS_I18N_KEYS.detailLoadFailed
          : LISTINGS_I18N_KEYS.detailLoading
      );
  const saveGate = firstBlock(mandate, seedGate, busyGate);

  // The publish gate is the save gate PLUS everything that must be true for a
  // submission to be complete. Order is the order a person would be told:
  // may you act at all → is the form even answerable → are the photos in →
  // is the form itself clean.
  const publishGate = firstBlock(
    mandate,
    seedGate,
    categoryGate,
    schemaGate,
    // The type names (`size_grid`) are this build's vocabulary, not copy: a
    // seller can act on "finish it somewhere else", never on the identifier.
    // Named by the feature, for the same reason.
    undrawableBlocking.length > 0
      ? actionBlocked(LISTINGS_I18N_KEYS.composeBlockedUnsupportedType, {
          features: undrawableBlocking.map((one) => t(featureName(one))).join(", "),
        })
      : actionAvailable(),
    invalidImages.length > 0
      ? actionBlocked(LISTINGS_I18N_KEYS.composeImageInvalid, {
          count: invalidImages.length,
        })
      : actionAvailable(),
    options.images?.settled ?? actionAvailable(),
    busyGate,
    publishListing.isPending
      ? actionBlocked(LISTINGS_I18N_KEYS.composeBlockedBusy)
      : actionAvailable(),
    // "Fix the highlighted fields first" is only true once something IS
    // highlighted — the mirror reaches the fields only after `showErrors`.
    // Before that the same block has to say what is actually missing.
    Object.keys(mirror).length > 0
      ? actionBlocked(
          showErrors
            ? LISTINGS_I18N_KEYS.composeBlockedMirror
            : LISTINGS_I18N_KEYS.composeBlockedIncomplete,
          showErrors ? undefined : { count: Object.keys(mirror).length }
        )
      : actionAvailable()
  );

  /**
   * Create the row on demand: the id is what every other write needs.
   *
   * Created REGARDLESS of the category (D261). The create body carries the
   * category when there is one and is `{}` when there is not — both are valid
   * to `POST /listings/` since 0.21.4 — so the earliest save any surface makes
   * produces an id, and a category picked afterwards is written by the next
   * `save-draft` like any other field.
   */
  const ensureListingId = useCallback(async (): Promise<number | undefined> => {
    if (listingId !== undefined && listingId > 0) return listingId;
    const draft = await createDraft.mutateAsync(
      createDraftBody(effectiveValues.categoryId)
    );
    setListingId(draft.id);
    options.onDraftCreated?.(draft);
    return draft.id;
  }, [listingId, effectiveValues.categoryId, createDraft, options]);

  const persist = useCallback(async (): Promise<number | undefined> => {
    const id = await ensureListingId();
    if (id === undefined) return undefined;
    // The id comes from `ensureListingId`, not from this closure's render:
    // creating the row and saving into it happen in ONE gesture, and the
    // state update that records the new id has not committed yet.
    const body = draftPatchFromValues(effectiveValues, options.features, {
      vocabularyClient,
    });
    // Blank in the form and not on the shelf: what this body takes off the row.
    // A unit without a number is not: only its entry tells that it is blank.
    const emptied = options.features.filter(
      (one) =>
        isBlank(effectiveValues.features[one.slug]) && isBlank(shelf.current.values[one.slug])
    );
    const stored = storedCleared.current;
    // A field this body does not write keeps whatever the row recorded for it.
    const unwritten = (field: TwinField): boolean =>
      (field === "features" && !("features_draft" in body)) ||
      (field === "images" && !("images_draft" in body));
    const cleared =
      publishedValues === undefined
        ? stored
        : clearedTwinFields(effectiveValues, publishedValues)
            .filter((field) => !unwritten(field))
            .concat(stored.filter(unwritten));
    await saveDraft.mutateAsync({
      id,
      body:
        cleared.join() === stored.join()
          ? body
          : { ...body, draft_meta: { [CLEARED_FIELDS_META_KEY]: cleared } },
    });
    storedCleared.current = cleared;
    // What was SENT, not what the form holds by the time the answer comes: an
    // edit made meanwhile stays an unsaved one. Merged, because a hidden or
    // shelved answer comes back whole only with the entry it was read from.
    const sent = body.features_draft as FeaturesDto | undefined;
    if (sent !== undefined) {
      savedEntries.current = {
        ...savedEntries.current,
        ...Object.fromEntries(emptied.map((one) => [one.slug, undefined])),
        ...sent,
      };
    }
    setSaved(true);
    return id;
  }, [
    ensureListingId,
    saveDraft,
    effectiveValues,
    options.features,
    vocabularyClient,
    publishedValues,
  ]);

  const save = useCallback((): void => {
    // Deliberately NOT arming `showErrors` here (D54): saves are
    // housekeeping — the flat page saves on every blur and the staged
    // composer on every step change — and a draft is allowed to be
    // incomplete; that is what a draft is. Arming the mirror on save meant
    // red "field is required" lines under untouched fields before the
    // person's first keystroke. The mirror reaches the fields on the SUBMIT
    // ATTEMPT: `publish()` below.
    if (!saveGate.available) return;
    setRefusal(undefined);
    void persist().catch(() => {
      // The mutation's own `error` carries it; swallowing the rejection here
      // only stops an unhandled-rejection warning for a failure the bag
      // already reports.
    });
  }, [saveGate.available, persist]);

  // `save` through a ref, so the effect below can run the CURRENT one without
  // re-firing every time the form changes shape.
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    if (saveRequest === 0) return;
    saveRef.current();
  }, [saveRequest]);

  const saveSoon = useCallback((): void => {
    setSaveRequest((current) => current + 1);
  }, []);

  const publish = useCallback((): void => {
    setShowErrors(true);
    if (!publishGate.available) return;
    setRefusal(undefined);
    void (async () => {
      try {
        // Always save first: publish reads the STORED draft, so publishing
        // without saving would promote whatever was there before the last
        // keystroke — and the person would be told their listing is fine
        // while a field they just fixed is still wrong on the server.
        const id = await persist();
        if (id === undefined) return;
        const response = await publishListing.mutateAsync(id);
        const result: PublishOutcome =
          response.status === "published"
            ? "live_edit_under_review"
            : "submitted_for_review";
        setOutcome(result);
        options.onPublished?.(response, result);
      } catch (thrown) {
        setRefusal(publishRefusal(thrown));
      }
    })();
  }, [publishGate.available, persist, publishListing, options]);

  const stage: ComposeStage =
    outcome !== undefined
      ? "published"
      : publishListing.isPending
        ? "publishing"
        : busy
          ? "saving"
          : effectiveValues.categoryId.length === 0
            ? "choosing_category"
            : "editing";

  return {
    stage,
    listingId,
    values: effectiveValues,
    listingState,
    isLiveEdit,
    draftNotReadable,

    setValue: (key, value) => {
      setSaved(false);
      setValues((current) => ({ ...current, [key]: value }));
    },
    setLocation: (location) => {
      setSaved(false);
      setValues((current) => ({ ...current, location }));
    },
    setFeature: (slug, value, source) => {
      // An omitted source is a person operating a control — the same default
      // `FeatureChangeSource` states, so a two-argument host is not silently
      // reclassified.
      const from: FeatureChangeSource = source ?? "user";
      setSaved(false);
      setValues((current) => ({
        ...withSavedEntries(current, savedEntries.current, shelf.current.values),
        features: { ...current.features, [slug]: value },
      }));
      setFeatureSources((current) =>
        current[slug] === from ? current : { ...current, [slug]: from }
      );
      options.onFeatureChange?.(slug, value, from);
    },
    setCategory: (categoryId, setOptions) => {
      setSaved(false);
      quietSwitch.current = setOptions?.quiet === true;
      // Told upwards FIRST and unconditionally: the container's schema read is
      // keyed by this id, and it must be asked for even when the composer is
      // uncontrolled — that is the wire `features` arrives on.
      options.onCategoryChange?.(categoryId);
      if (controlledCategory === undefined) {
        setValues((current) => {
          if (current.categoryId === categoryId) return current;
          // The features of the NEW category are not known yet (the
          // container's schema read has not run), so nothing is pruned here —
          // pruning happens in the effect below, once they arrive. Recording
          // the intent, not guessing the outcome.
          return { ...current, categoryId };
        });
      }
      setDropped([]);
      setRefusal(undefined);
    },
    droppedOnCategoryChange: dropped,
    featureSources,

    mirror,
    fieldErrors,
    refusal,
    firstUnsatisfied,
    unsupported,
    undrawableBlocking,
    invalidImages,
    discardInvalidImages,

    saveGate,
    publishGate,
    save,
    saveSoon,
    publish,
    saving: busy,
    publishing: publishListing.isPending,
    saved,
    saveError: saveThrown,
    outcome,
  };
}

/** Renderless: the bag, handed to a render prop. */
export function ListingComposer(
  props: UseListingComposerOptions & {
    children: (bag: ListingComposerBag) => ReactNode;
  }
): ReactElement {
  const bag = useListingComposer(props);
  return <>{props.children(bag)}</>;
}
