/**
 * An answer to a row this build cannot draw survives the edit of its listing.
 *
 * `save-draft` replaces the whole `features_draft` map, so an answer missing
 * from the body is an answer deleted. Every case goes the way of a real edit:
 * read the stored listing, change another field, save, look at the body.
 */
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { FeatureDef, FeaturesDto } from "@stapel/attributes-react";
import { fromFeaturesDto } from "@stapel/attributes-react";
import { actionAvailable } from "@stapel/core";
import { BUILTIN_VALUE_EDITOR_TYPES, FeatureFields } from "@stapel/attributes-react/default";
import { ListingComposerPage } from "../src/default/index.js";
import {
  LISTINGS_I18N_KEYS,
  draftPatchFromValues,
  draftValuesFromDetail,
  draftValuesFromWire,
  droppedFeatureSlugs,
  invalidListingImages,
  isListingImageRef,
  useListingComposer,
} from "../src/index.js";
import type {
  ListingComposerBag,
  ListingDraft,
  UseListingComposerOptions,
} from "../src/index.js";
import { TestProviders, mockServer } from "./harness.js";
import type { MockServer } from "./harness.js";
import { useEffect } from "react";
import type { ReactNode } from "react";
import { DRAFT, FEATURES, detail } from "./fixtures.js";

const GALLERY = { refs: ["image/9f2c1a"], settled: actionAvailable() };

/** A row whose config names no type. */
const UNTYPED: FeatureDef = { slug: "warranty", name: "Warranty", config: {} };
/** A row of a type no editor here draws. */
const UNKNOWN: FeatureDef = {
  slug: "size_grid",
  name: "Size grid",
  config: { type: "size_grid" },
};

const DRAWABLE = {
  brand: { type: "select", value: ["bosch"] },
  power: { type: "int", value: 900 },
};
const STORED = {
  ...DRAWABLE,
  warranty: { type: "string", value: "12 months" },
  size_grid: { type: "size_grid", value: { rows: [[38, 24.5]] }, system: "eu" },
};

function stored(features: Record<string, unknown> = STORED): ListingDraft {
  return {
    ...DRAFT,
    title_draft: "Bosch GSB 1200",
    description_draft: "Barely used, one owner.",
    images_draft: ["image/9f2c1a"],
    features_draft: features as unknown as NonNullable<ListingDraft["features_draft"]>,
  };
}

function server(draft: ListingDraft = stored()): MockServer {
  return mockServer({
    "/listings/42/": { body: detail({ id: 42 }) },
    "/listings/42/draft/": { body: draft },
    "/listings/42/save-draft/": { body: draft },
    "/listings/42/publish/": {
      body: { published: true, listing_id: 42, status: "published" },
    },
  });
}

async function editTitle(value: string): Promise<void> {
  const title = screen.getByTestId<HTMLInputElement>("listings-composer-title");
  await waitFor(() => {
    expect(title.value).toBe("Bosch GSB 1200");
  });
  fireEvent.change(title, { target: { value } });
  await act(async () => {
    fireEvent.blur(title);
  });
}

async function savedFeatures(srv: MockServer): Promise<unknown> {
  await waitFor(() => {
    expect(srv.matching("/listings/42/save-draft/").length).toBeGreaterThan(0);
  });
  const body = srv.lastBody("/listings/42/save-draft/") as Record<string, unknown>;
  return body["features_draft"];
}

const REF: FeatureDef = {
  slug: "vendor",
  name: "Brand",
  config: { type: "ref_select", optionsRef: { vocabulary: "phones", level: "Vendor" } },
};

type PageProps = Partial<Parameters<typeof ListingComposerPage>[0]>;

function mount(srv: MockServer, features: readonly FeatureDef[], props: PageProps = {}) {
  return render(
    <TestProviders server={srv}>
      <ListingComposerPage listingId={42} features={features} images={GALLERY} {...props} />
    </TestProviders>
  );
}

const saves = (srv: MockServer): Record<string, unknown>[] =>
  srv.matching("/listings/42/save-draft/").map((call) => call.body as Record<string, unknown>);

/** A gated button is `aria-disabled`, never html-disabled. */
const isOff = (testId: string): boolean =>
  screen.getByTestId(testId).getAttribute("aria-disabled") === "true";

async function press(testId: string): Promise<void> {
  await waitFor(() => expect(isOff(testId)).toBe(false));
  await act(async () => {
    fireEvent.click(screen.getByTestId(testId));
  });
}

describe("an edit of another field keeps the answers nobody here can draw", () => {
  it("sends the answer of a row without a type back as it came", async () => {
    const srv = server();
    mount(srv, [...FEATURES, UNTYPED]);
    await editTitle("Bosch GSB 1200 v2");
    expect(await savedFeatures(srv)).toEqual({ ...DRAWABLE, warranty: STORED.warranty });
  });

  it("sends the answer of an unknown type back whole, extra keys included", async () => {
    const srv = server();
    mount(srv, [...FEATURES, UNKNOWN]);
    await editTitle("Bosch GSB 1200 v2");
    expect(await savedFeatures(srv)).toEqual({ ...DRAWABLE, size_grid: STORED.size_grid });
  });

  it("sends a vocabulary answer back whole while there is no vocabulary to ask", async () => {
    const entry = { type: "ref_select", value: ["apple"], labels: ["Apple"] };
    const srv = server(stored({ vendor: entry }));
    mount(srv, [...FEATURES, REF]);
    await editTitle("Bosch GSB 1200 v2");
    expect(await savedFeatures(srv)).toEqual({ vendor: entry });
  });

  it("keeps it on the Save button, on publish and on the publish after a refusal", async () => {
    const draft = stored();
    let publishes = 0;
    const srv = mockServer({
      "/listings/42/": { body: detail({ id: 42 }) },
      "/listings/42/draft/": { body: draft },
      "/listings/42/save-draft/": { body: draft },
      "/listings/42/publish/": () => {
        publishes += 1;
        return publishes === 1
          ? { status: 500, body: {} }
          : { body: { published: true, listing_id: 42, status: "published" } };
      },
    });
    mount(srv, [...FEATURES, UNTYPED, UNKNOWN]);
    await editTitle("Bosch GSB 1200 v2");
    await savedFeatures(srv);
    await press("listings-composer-save");
    await waitFor(() => expect(saves(srv).length).toBe(2));
    await press("listings-composer-publish");
    await waitFor(() => expect(publishes).toBe(1));
    await press("listings-composer-publish");
    await waitFor(() => expect(publishes).toBe(2));
    expect(saves(srv).length).toBe(4);
    for (const body of saves(srv)) expect(body["features_draft"]).toEqual(STORED);
  });

  it("leaves the body of an all-drawable form as it is", async () => {
    const srv = server(stored({ ...DRAWABLE, power: { ...DRAWABLE.power, note: "x" } }));
    mount(srv, FEATURES);
    await editTitle("Bosch GSB 1200 v2");
    expect(await savedFeatures(srv)).toEqual(DRAWABLE);
  });
});

describe("a host that writes its own bodies", () => {
  it("gets the answers from the values alone, from either seed", () => {
    const features = [...FEATURES, UNTYPED, UNKNOWN];
    const fromTwin = draftValuesFromWire(stored());
    expect(draftPatchFromValues(fromTwin, features).features_draft).toEqual(STORED);
    const fromDetail = draftValuesFromDetail(detail({ id: 42 }), STORED);
    expect(draftPatchFromValues(fromDetail, features).features_draft).toEqual(STORED);
  });

  it("sends a new value under the stored type's row, not the stored one", () => {
    const values = draftValuesFromWire(stored());
    const changed = { ...values, features: { ...values.features, size_grid: { rows: [] } } };
    expect(draftPatchFromValues(changed, [UNKNOWN]).features_draft).toEqual({
      size_grid: { type: "size_grid", value: { rows: [] } },
    });
  });
});

describe("the rule is the one drawable rows follow", () => {
  const HIDES: FeatureDef = {
    ...UNKNOWN,
    rules: [
      { effect: "hide", when: { all: [{ feature: "power", op: "filled" }] } },
    ] as unknown as NonNullable<FeatureDef["rules"]>,
  };

  it("a rule that hides the row leaves its answer out of the body", () => {
    const values = draftValuesFromWire(stored());
    expect(draftPatchFromValues(values, [...FEATURES, HIDES]).features_draft).toEqual(DRAWABLE);
    const shown = { ...values, features: { ...values.features, power: undefined } };
    expect(draftPatchFromValues(shown, [...FEATURES, HIDES]).features_draft).toEqual({
      brand: DRAWABLE.brand,
      size_grid: STORED.size_grid,
    });
  });

  it("another category keeps the answer when it asks the same row, and names it when not", () => {
    const values = draftValuesFromWire(stored());
    const required = [{ ...UNTYPED, mandatory: true }];
    expect(droppedFeatureSlugs(values.features, required, values.storedFeatures)).toEqual([
      "brand",
      "power",
      "size_grid",
    ]);
    expect(droppedFeatureSlugs(values.features, FEATURES, values.storedFeatures)).toEqual([
      "size_grid",
      "warranty",
    ]);
  });

  it("a category that asks for it again brings the answer back whole", async () => {
    const srv = server();
    const wrapper = ({ children }: { children: ReactNode }): ReactNode => (
      <TestProviders server={srv}>{children}</TestProviders>
    );
    const WITH = [...FEATURES, UNKNOWN];
    const { result, rerender } = renderHook(
      (props: { features: readonly FeatureDef[] }): ListingComposerBag =>
        useListingComposer({ listingId: 42, features: props.features, images: GALLERY }),
      { wrapper, initialProps: { features: WITH } }
    );
    await waitFor(() => expect(result.current.values.features["size_grid"]).toBeDefined());
    act(() => result.current.setCategory("other"));
    rerender({ features: [...FEATURES] });
    await waitFor(() => expect(result.current.droppedOnCategoryChange).toContain("size_grid"));
    const sent = (rows: readonly FeatureDef[]): Record<string, unknown> =>
      draftPatchFromValues(result.current.values, rows).features_draft as Record<string, unknown>;
    expect(sent(FEATURES)["size_grid"]).toBeUndefined();
    act(() => result.current.setCategory("tools"));
    rerender({ features: WITH });
    await waitFor(() =>
      expect(sent(WITH)["size_grid"]).toEqual(STORED.size_grid)
    );
  });
});

describe("what the person is told", () => {
  it("shows a readable answer and the row's name, and never the stored data", async () => {
    mount(server(), [...FEATURES, UNTYPED, UNKNOWN]);
    await waitFor(() => {
      expect(screen.getAllByTestId("attributes-unsupported-type")).toHaveLength(2);
      expect(screen.getByTestId("attributes-undrawable-value").textContent).toContain("12 months");
    });
    const page = document.body.textContent ?? "";
    expect(page).toContain("Warranty");
    expect(page).toContain("This detail has a saved answer");
    expect(page).not.toMatch(/24\.5|rows|size_grid|object Object/);
  });

  it("says why a required, unanswered row stops the publish, at the row and at the button", async () => {
    const srv = server(stored(DRAWABLE));
    mount(srv, [...FEATURES, { ...UNTYPED, mandatory: true }]);
    await waitFor(() =>
      expect(screen.getByTestId("listings-composer-footer").textContent).toContain(
        "Warranty: this page cannot fill this in"
      )
    );
    const row = screen.getByTestId("attributes-unsupported-type");
    expect(row.textContent).toContain("is required and cannot be filled in here");
    fireEvent.click(screen.getByTestId("listings-composer-goto-missing"));
    // Nothing in the row takes an answer, so the row itself takes the focus.
    await waitFor(() => expect(document.activeElement).toBe(row.closest(".ant-form-item")));
    // The draft is the person's to save.
    await press("listings-composer-save");
    expect(await savedFeatures(srv)).toEqual(DRAWABLE);
  });

  it("lets a listing out when the row is answered or asks for nothing", async () => {
    mount(server(stored({ ...DRAWABLE, warranty: STORED.warranty })), [
      ...FEATURES,
      { ...UNTYPED, mandatory: true },
      UNKNOWN,
    ]);
    await waitFor(() => expect(isOff("listings-composer-publish")).toBe(false));
  });
});

describe("photos a host hands over", () => {
  it("accepts a CDN reference and nothing else", () => {
    for (const good of ["image/9f2c1a", "product/abc_12-3", `image/${"a".repeat(64)}`]) {
      expect(isListingImageRef(good)).toBe(true);
    }
    for (const bad of [
      "https://cdn.example/a.jpg",
      "blob:https://shop.example/1",
      "data:image/png;base64,AA",
      "",
      " ",
      "abc",
      "image/a/b",
      null,
      7,
      { ref: "image/a" },
    ]) {
      expect(isListingImageRef(bad)).toBe(false);
    }
  });

  it("never judges a value the listing already holds", () => {
    const values = draftValuesFromWire({ ...stored(), images_draft: ["legacy.jpg"] });
    expect(invalidListingImages(values)).toEqual([]);
    expect(draftPatchFromValues(values, FEATURES).images_draft).toEqual(["legacy.jpg"]);
  });

  it("sends no gallery with a bad value in it, and tells the host and the person", async () => {
    const onInvalidImages = vi.fn();
    const srv = server();
    const bad = "https://cdn.example/a.jpg";
    mount(srv, [...FEATURES, UNTYPED], {
      onInvalidImages,
      gallerySlot: <div />,
      images: { refs: ["image/9f2c1a", bad], settled: actionAvailable() },
    });
    await editTitle("Bosch GSB 1200 v2");
    await savedFeatures(srv);
    const body = saves(srv)[0] ?? {};
    expect("images_draft" in body).toBe(false);
    expect(body["title_draft"]).toBe("Bosch GSB 1200 v2");
    expect(onInvalidImages.mock.calls).toEqual([[[bad]]]);
    expect(screen.getByTestId("listings-composer-images-error").textContent).toContain(
      "Some photos cannot be attached to the listing (1)"
    );
    expect(screen.getByTestId("listings-composer-footer").textContent).toContain(
      "Some photos cannot be attached"
    );
    expect(document.body.textContent).not.toContain("cdn.example");
  });

  it("leaves a deliberate clear of the photos on record while the gallery is not sent", async () => {
    const srv = mockServer({
      "/listings/42/": { body: { ...detail({ id: 42 }), images: ["image/old"] } },
      "/listings/42/draft/": {
        body: {
          ...stored(),
          images_draft: [],
          draft_meta: { composer_cleared_fields: ["images"] },
        },
      },
      "/listings/42/save-draft/": { body: stored() },
    });
    mount(srv, FEATURES, {
      images: { refs: ["https://cdn.example/a.jpg"], settled: actionAvailable() },
    });
    await editTitle("Bosch GSB 1200 v2");
    await savedFeatures(srv);
    // Restated only when it changes: an absent key leaves the record alone.
    expect(saves(srv)[0]?.["draft_meta"]).toBeUndefined();
  });

  it("lets the person go on without a photo they cannot see, and saves the rest", async () => {
    const srv = server();
    // No gallery on the page: nothing but this section could offer a way out.
    mount(srv, FEATURES, {
      images: { refs: ["image/9f2c1a", "blob:https://shop.example/1"], settled: actionAvailable() },
    });
    await waitFor(() => expect(isOff("listings-composer-publish")).toBe(true));
    await editTitle("Bosch GSB 1200 v2");
    await press("listings-composer-discard-images");
    await waitFor(() => expect(saves(srv).at(-1)?.["images_draft"]).toEqual(["image/9f2c1a"]));
    await waitFor(() => expect(isOff("listings-composer-publish")).toBe(false));
    expect(screen.queryByTestId("listings-composer-images-error")).toBeNull();
  });

  it("keeps the listing's own photos when everything handed over was refused", async () => {
    const srv = server();
    mount(srv, FEATURES, { images: { refs: ["blob:https://shop.example/1"], settled: actionAvailable() } });
    await editTitle("Bosch GSB 1200 v2");
    await press("listings-composer-discard-images");
    await waitFor(() => expect(saves(srv).at(-1)?.["images_draft"]).toEqual(["image/9f2c1a"]));
  });

  it("frees the publish once the photo is replaced", async () => {
    const srv = server();
    const wrapper = ({ children }: { children: ReactNode }): ReactNode => (
      <TestProviders server={srv}>{children}</TestProviders>
    );
    const { result, rerender } = renderHook(
      (props: { refs: string[] }) =>
        useListingComposer({
          listingId: 42,
          features: FEATURES,
          editorTypes: BUILTIN_VALUE_EDITOR_TYPES,
          images: { refs: props.refs, settled: actionAvailable() },
        }),
      { wrapper, initialProps: { refs: ["blob:https://shop.example/1"] } }
    );
    await waitFor(() =>
      expect(result.current.publishGate.block?.code).toBe(LISTINGS_I18N_KEYS.composeImageInvalid)
    );
    rerender({ refs: ["image/new1"] });
    await waitFor(() => expect(result.current.publishGate.available).toBe(true));
    expect(result.current.invalidImages).toEqual([]);
  });
});

type HookProps = Partial<UseListingComposerOptions>;

function hook(srv: MockServer, init: HookProps = {}) {
  return renderHook(
    (props: HookProps): ListingComposerBag =>
      useListingComposer({
        listingId: 42,
        features: FEATURES,
        editorTypes: BUILTIN_VALUE_EDITOR_TYPES,
        ...props,
      }),
    {
      initialProps: init,
      wrapper: ({ children }: { children: ReactNode }): ReactNode => (
        <TestProviders server={srv}>{children}</TestProviders>
      ),
    }
  );
}

const bagOf = (...refs: unknown[]): { refs: string[]; settled: typeof GALLERY.settled } => ({
  refs: refs as string[],
  settled: actionAvailable(),
});

const withPhotos = (...images_draft: string[]): ListingDraft => ({ ...stored(DRAWABLE), images_draft });

async function seeded(result: { current: ListingComposerBag }): Promise<void> {
  await waitFor(() => expect(result.current.values.title).toBe("Bosch GSB 1200"));
}

async function saveNow(result: { current: ListingComposerBag }, srv: MockServer): Promise<Record<string, unknown>> {
  const before = saves(srv).length;
  await waitFor(() => expect(result.current.saveGate.available).toBe(true));
  await act(async () => result.current.save());
  await waitFor(() => expect(saves(srv).length).toBe(before + 1));
  await waitFor(() => expect(result.current.saving).toBe(false));
  return saves(srv).at(-1) ?? {};
}

describe("which photos a save sends", () => {
  const OLD = "https://old.example/1.jpg";

  it("saves the removal of a photo of an older shape", async () => {
    const srv = server(withPhotos(OLD));
    const { result, rerender } = hook(srv, { images: bagOf(OLD) });
    await seeded(result);
    rerender({ images: bagOf() });
    expect((await saveNow(result, srv))["images_draft"]).toEqual([]);
  });

  it("judges nothing until the listing is in the form", async () => {
    const onInvalidImages = vi.fn();
    const srv = server(withPhotos(OLD, "image/a"));
    const { result } = hook(srv, { images: bagOf(OLD, "image/a"), onInvalidImages });
    expect(result.current.invalidImages).toEqual([]);
    expect(result.current.mirror["images"]).toBeUndefined();
    act(() => result.current.discardInvalidImages?.());
    await seeded(result);
    expect(onInvalidImages).not.toHaveBeenCalled();
    expect((await saveNow(result, srv))["images_draft"]).toEqual([OLD, "image/a"]);
  });

  it("keeps a photo of an older shape removed when it left before the listing was read", async () => {
    const srv = server(withPhotos(OLD));
    const { result, rerender } = hook(srv, { images: bagOf(OLD) });
    rerender({ images: bagOf() });
    expect(result.current.saveGate.available).toBe(false);
    await seeded(result);
    expect((await saveNow(result, srv))["images_draft"]).toEqual([]);
  });

  it("goes on without them for a host that has no upload bag", async () => {
    const srv = server(withPhotos("image/a"));
    const { result } = hook(srv);
    await seeded(result);
    act(() => result.current.setValue("images", ["image/a", "blob:x"]));
    expect(result.current.invalidImages).toEqual(["blob:x"]);
    act(() => result.current.discardInvalidImages?.());
    expect(result.current.invalidImages).toEqual([]);
    expect((await saveNow(result, srv))["images_draft"]).toEqual(["image/a"]);
  });

  it("tells one object from another", async () => {
    const onInvalidImages = vi.fn();
    const { result, rerender } = hook(server(), { images: bagOf("image/a", { u: 1 }), onInvalidImages });
    await seeded(result);
    act(() => result.current.discardInvalidImages?.());
    rerender({ images: bagOf("image/a", { u: 1 }), onInvalidImages });
    expect(result.current.invalidImages).toEqual([]);
    rerender({ images: bagOf("image/a", { u: 2 }), onInvalidImages });
    expect(result.current.invalidImages).toEqual([{ u: 2 }]);
    expect(onInvalidImages).toHaveBeenCalledTimes(2);
    act(() => result.current.discardInvalidImages?.());
    const [one, two] = [new File(["1"], "1"), new File(["2"], "2")];
    rerender({ images: bagOf("image/a", one), onInvalidImages });
    act(() => result.current.discardInvalidImages?.());
    rerender({ images: bagOf("image/a", two), onInvalidImages });
    expect(result.current.invalidImages).toEqual([two]);
  });

  describe("a discard brings back nothing the person removed", () => {
    /** The photos a save sends after the bag went through `steps`. */
    async function afterDiscard(steps: readonly (readonly string[])[]): Promise<unknown> {
      const srv = server(withPhotos("image/a"));
      const { result, rerender, unmount } = hook(srv, { images: bagOf(...(steps[0] ?? [])) });
      await seeded(result);
      for (const refs of steps.slice(1)) rerender({ images: bagOf(...refs) });
      act(() => result.current.discardInvalidImages?.());
      const sent = (await saveNow(result, srv))["images_draft"];
      unmount();
      return sent;
    }

    it("a photo that left the bag was removed", async () => {
      expect(await afterDiscard([["image/a", "blob:x"], ["blob:x"]])).toEqual([]);
      expect(await afterDiscard([["image/a"], ["blob:x"]])).toEqual([]);
      expect(await afterDiscard([["image/a"], [], ["blob:x"]])).toEqual([]);
    });

    it("the listing's own photo stays when the bag has never held it", async () => {
      expect(await afterDiscard([["blob:x"]])).toEqual(["image/a"]);
    });

    it("without a bag only the refused values go", async () => {
      const srv = server(withPhotos("image/a", "image/b"));
      const { result } = hook(srv);
      await seeded(result);
      act(() => result.current.setValue("images", ["image/b", "blob:x"]));
      act(() => result.current.discardInvalidImages?.());
      expect((await saveNow(result, srv))["images_draft"]).toEqual(["image/b"]);
      act(() => result.current.setValue("images", ["blob:x"]));
      act(() => result.current.discardInvalidImages?.());
      expect((await saveNow(result, srv))["images_draft"]).toEqual([]);
    });
  });

  it("accepts an older photo that only the published half holds", async () => {
    const srv = mockServer({
      "/listings/42/": { body: { ...detail({ id: 42 }), images: [OLD] } },
      "/listings/42/draft/": { body: withPhotos("image/a") },
      "/listings/42/save-draft/": { body: stored() },
    });
    const { result } = hook(srv, { images: bagOf(OLD, "image/a") });
    await seeded(result);
    expect(result.current.invalidImages).toEqual([]);
  });
});

describe("an answer changed in this session", () => {
  const TYPED: FeatureDef = { slug: "warranty", name: "Warranty", config: { type: "string" } };
  const WARRANTY = { type: "string", value: "12 months" };

  it("is kept whole by a row without a type once it is saved", async () => {
    const srv = server(stored({ warranty: WARRANTY }));
    const { result, rerender } = hook(srv, { features: [TYPED] });
    await seeded(result);
    act(() => result.current.setFeature("warranty", "24 months"));
    await saveNow(result, srv);
    act(() => result.current.setCategory("other"));
    rerender({ features: [UNTYPED] });
    expect(result.current.droppedOnCategoryChange).toEqual([]);
    expect((await saveNow(result, srv))["features_draft"]).toEqual({
      warranty: { type: "string", value: "24 months" },
    });
  });

  it("is named and shelved when it was not saved, and comes back where it can be drawn", async () => {
    const srv = server(stored({ warranty: WARRANTY }));
    const { result, rerender } = hook(srv, { features: [TYPED] });
    await seeded(result);
    act(() => result.current.setFeature("warranty", "24 months"));
    act(() => result.current.setCategory("other"));
    rerender({ features: [UNTYPED] });
    await waitFor(() => expect(result.current.droppedOnCategoryChange).toEqual(["warranty"]));
    act(() => result.current.setCategory("tools"));
    rerender({ features: [TYPED] });
    await waitFor(() => expect(result.current.values.features["warranty"]).toBe("24 months"));
  });

  /** A server whose saves answer only after `release`. */
  function held(answers: FeaturesDto = { warranty: WARRANTY }): { srv: MockServer; slow: MockServer; release: () => void } {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const srv = server(stored(answers));
    const slow: MockServer = {
      ...srv,
      fetch: async (input, init) => {
        const answer = await srv.fetch(input, init);
        if (String(input).includes("save-draft")) await gate;
        return answer;
      },
    };
    return { srv, slow, release };
  }

  it("stays saved when an edit made meanwhile hides its row from the next save", async () => {
    const { srv, slow, release } = held();
    const hides: FeatureDef = {
      ...TYPED,
      rules: [
        { effect: "hide", when: { all: [{ feature: "power", op: "filled" }] } },
      ] as unknown as NonNullable<FeatureDef["rules"]>,
    };
    const form = hook(slow, { features: [...FEATURES, hides] });
    await seeded(form.result);
    act(() => form.result.current.setFeature("warranty", "24 months"));
    act(() => form.result.current.save());
    await waitFor(() => expect(saves(srv)).toHaveLength(1));
    act(() => form.result.current.setFeature("power", 900));
    await act(async () => release());
    await waitFor(() => expect(form.result.current.saving).toBe(false));
    expect((await saveNow(form.result, srv))["features_draft"]).toEqual({ power: DRAWABLE.power });
    await moveTo(form, "other", [UNTYPED]);
    expect(own(form.result.current, [UNTYPED])).toEqual({
      warranty: { type: "string", value: "24 months" },
    });
  });

  it("is not taken for saved when the save answers after a newer edit", async () => {
    const { srv, slow, release } = held();
    const { result, rerender } = hook(slow, { features: [TYPED] });
    await seeded(result);
    act(() => result.current.setFeature("warranty", "24 months"));
    act(() => result.current.save());
    await waitFor(() => expect(saves(srv)).toHaveLength(1));
    act(() => result.current.setFeature("warranty", "36 months"));
    await act(async () => release());
    await waitFor(() => expect(result.current.saving).toBe(false));
    expect(result.current.values.features["warranty"]).toBe("36 months");
    act(() => result.current.setCategory("other"));
    rerender({ features: [UNTYPED] });
    await waitFor(() => expect(result.current.droppedOnCategoryChange).toEqual(["warranty"]));
    expect(result.current.values.storedFeatures?.["warranty"]?.value).toBe("24 months");
  });

  /** What a host building its own body sends for these rows. */
  const own = (bag: ListingComposerBag, rows: readonly FeatureDef[]): unknown =>
    draftPatchFromValues(bag.values, rows).features_draft;

  async function moveTo(
    { result, rerender }: Pick<ReturnType<typeof hook>, "result" | "rerender">,
    category: string,
    features: readonly FeatureDef[]
  ): Promise<void> {
    act(() => result.current.setCategory(category));
    rerender({ features });
    await act(async () => Promise.resolve());
  }

  it("comes back whole after saves made in a category that does not ask for it", async () => {
    const srv = server(stored({ warranty: WARRANTY, size_grid: STORED.size_grid }));
    const form = hook(srv, { features: [TYPED, UNKNOWN] });
    await seeded(form.result);
    act(() => form.result.current.setFeature("warranty", "24 months"));
    await saveNow(form.result, srv);
    await moveTo(form, "other", FEATURES);
    act(() => form.result.current.setFeature("power", 900));
    await saveNow(form.result, srv);
    await moveTo(form, "tools", [UNTYPED, UNKNOWN]);
    const whole = { warranty: { type: "string", value: "24 months" }, size_grid: STORED.size_grid };
    expect(own(form.result.current, [UNTYPED, UNKNOWN])).toEqual(whole);
    expect((await saveNow(form.result, srv))["features_draft"]).toEqual(whole);
  });

  it("is no saved answer once it was cleared and saved", async () => {
    const srv = server(stored({ warranty: WARRANTY }));
    const form = hook(srv, { features: [TYPED] });
    await seeded(form.result);
    act(() => form.result.current.setFeature("warranty", ""));
    await saveNow(form.result, srv);
    act(() => form.result.current.setFeature("warranty", "12 months"));
    await moveTo(form, "other", [UNTYPED]);
    expect(form.result.current.droppedOnCategoryChange).toEqual(["warranty"]);
    expect(form.result.current.values.storedFeatures?.["warranty"]).toBeUndefined();
  });

  it("does not take a hidden or shelved answer for a cleared one", async () => {
    const hides: FeatureDef = {
      ...UNKNOWN,
      rules: [
        { effect: "hide", when: { all: [{ feature: "power", op: "filled" }] } },
      ] as unknown as NonNullable<FeatureDef["rules"]>,
    };
    const srv = server(stored({ ...DRAWABLE, size_grid: STORED.size_grid, warranty: WARRANTY }));
    const refuses: FeatureDef = {
      slug: "warranty",
      name: "Warranty",
      config: { type: "select", options: [{ value: "yes", label: "Yes" }] },
    };
    const form = hook(srv, { features: [...FEATURES, hides, UNTYPED] });
    await seeded(form.result);
    await moveTo(form, "other", [...FEATURES, hides, refuses]);
    expect(form.result.current.droppedOnCategoryChange).toEqual(["warranty"]);
    expect((await saveNow(form.result, srv))["features_draft"]).toEqual(DRAWABLE);
    await moveTo(form, "tools", [...FEATURES, UNKNOWN, UNTYPED]);
    expect((await saveNow(form.result, srv))["features_draft"]).toEqual({
      ...DRAWABLE,
      size_grid: STORED.size_grid,
      warranty: WARRANTY,
    });
  });

  it("holds the publish while a required row without a type cannot send it", async () => {
    const { result } = hook(server(stored({ warranty: WARRANTY })), {
      features: [{ ...UNTYPED, mandatory: true }],
    });
    await seeded(result);
    expect(result.current.undrawableBlocking).toEqual([]);
    act(() => result.current.setFeature("warranty", "24 months"));
    expect(result.current.undrawableBlocking?.map((one) => one.slug)).toEqual(["warranty"]);
  });

  it("is not owed or named as lost when it is a unit without a number", async () => {
    const row: FeatureDef = { slug: "weight", name: "Weight", config: {} };
    const srv = server(stored({ weight: { type: "convertible_unit", value: null, unit: "kg" } }));
    const form = hook(srv, { features: [{ ...row, mandatory: true }] });
    await seeded(form.result);
    expect(form.result.current.undrawableBlocking?.map((one) => one.slug)).toEqual(["weight"]);
    await moveTo(form, "other", [{ ...row, group: "Size" }, UNKNOWN]);
    expect(form.result.current.droppedOnCategoryChange).toEqual([]);
  });

  const notice = (bag: ListingComposerBag, rows: readonly FeatureDef[], srv: MockServer): string => {
    const { unmount } = render(
      <TestProviders server={srv}>
        <FeatureFields
          features={rows}
          values={bag.values.features}
          {...(bag.values.storedFeatures === undefined ? {} : { stored: bag.values.storedFeatures })}
          onChange={() => undefined}
        />
      </TestProviders>
    );
    const text = screen.queryByTestId("attributes-unsupported-type")?.textContent ?? "";
    unmount();
    return text;
  };

  it.each([{}, { type: "exotic" }])("stays a blank unit after a save and an edit, %j", async (config) => {
    const row: FeatureDef = { slug: "w", name: "W", config, mandatory: true };
    const rows = [...FEATURES, row];
    const srv = server(stored({ ...DRAWABLE, w: { type: "convertible_unit", value: null, unit: "kg" } }));
    const { result } = hook(srv, { features: rows });
    await seeded(result);
    await saveNow(result, srv);
    act(() => result.current.setFeature("power", 901));
    expect((await saveNow(result, srv))["features_draft"]).not.toHaveProperty("w");
    expect(result.current.undrawableBlocking).toEqual([row]);
    expect(notice(result.current, rows, srv)).not.toContain("stays as it is");
  });

  it("is sent when it was changed back while the save of the change was in flight", async () => {
    const { srv, slow, release } = held();
    const form = hook(slow, { features: [...FEATURES, TYPED] });
    await seeded(form.result);
    act(() => form.result.current.setFeature("warranty", "24 months"));
    act(() => form.result.current.save());
    await waitFor(() => expect(saves(srv)).toHaveLength(1));
    act(() => form.result.current.setFeature("warranty", "12 months"));
    await moveTo(form, "other", [...FEATURES, UNTYPED]);
    await act(async () => release());
    await waitFor(() => expect(form.result.current.saving).toBe(false));
    act(() => form.result.current.setFeature("power", 901));
    expect((await saveNow(form.result, srv))["features_draft"]).toMatchObject({ warranty: WARRANTY });
  });

  it("comes back from the shelf when it was changed back in flight", async () => {
    const { srv, slow, release } = held();
    const form = hook(slow, { features: [...FEATURES, TYPED] });
    await seeded(form.result);
    act(() => form.result.current.setFeature("warranty", "24 months"));
    act(() => form.result.current.save());
    await waitFor(() => expect(saves(srv)).toHaveLength(1));
    act(() => form.result.current.setFeature("warranty", "12 months"));
    await moveTo(form, "other", FEATURES);
    await act(async () => release());
    await waitFor(() => expect(form.result.current.saving).toBe(false));
    act(() => form.result.current.setFeature("power", 901));
    await moveTo(form, "tools", [...FEATURES, UNTYPED]);
    expect((await saveNow(form.result, srv))["features_draft"]).toMatchObject({ warranty: WARRANTY });
  });

  it("comes back from the shelf of a category that refuses it, saved in flight and saved again there", async () => {
    const { srv, slow, release } = held();
    const form = hook(slow, { features: [...FEATURES, TYPED] });
    await seeded(form.result);
    act(() => form.result.current.setFeature("warranty", "24 months"));
    act(() => form.result.current.save());
    await waitFor(() => expect(saves(srv)).toHaveLength(1));
    const refuses: FeatureDef = {
      ...TYPED,
      config: { type: "select", options: [{ value: "yes", label: "Yes" }] },
    };
    await moveTo(form, "other", [...FEATURES, refuses]);
    await act(async () => release());
    await waitFor(() => expect(form.result.current.saving).toBe(false));
    await saveNow(form.result, srv);
    await moveTo(form, "tools", [...FEATURES, UNTYPED]);
    expect((await saveNow(form.result, srv))["features_draft"]).toMatchObject({
      warranty: { type: "string", value: "24 months" },
    });
  });

  describe("is in the body, named as dropped, hidden or blank, whatever was saved meanwhile", () => {
    const text = (value: string): FeaturesDto[string] => ({ type: "string", value });
    const unit = (value: number | null): FeaturesDto[string] => ({
      type: "convertible_unit",
      value,
      unit: "kg",
    });
    const kinds = {
      text: { old: text("12"), new: text("24"), neither: text("36"), blank: text("") },
      unit: { old: unit(5), new: unit(6), neither: unit(7), blank: unit(null) },
      "unit, blank at first": { old: unit(null), new: unit(6), neither: unit(7), blank: unit(null) },
      "unit, blanked by the save": { old: unit(5), new: unit(null), neither: unit(7), blank: unit(null) },
    };
    const hide = [
      { effect: "hide", when: { all: [{ feature: "power", op: "filled" }] } },
    ] as unknown as NonNullable<FeatureDef["rules"]>;
    const cases = (Object.keys(kinds) as (keyof typeof kinds)[]).flatMap((kind) =>
      (["old", "new", "neither", "blank"] as const).flatMap((holds) =>
        (["drawable", "untyped", "unknown", "untyped, hidden", "unknown, hidden"] as const).flatMap(
          (row) =>
            (["before", "after"] as const).map((answers) => ({ kind, holds, row, answers }))
        )
      )
    );

    it.each(cases)("$kind: form holds $holds, row $row, saved $answers the switch", async (one) => {
      const entries = kinds[one.kind];
      const read = (entry: FeaturesDto[string]): unknown => fromFeaturesDto({ w: entry })["w"];
      const base: FeatureDef = { slug: "w", name: "W", config: { type: entries.old.type } };
      const hidden = one.row.endsWith("hidden");
      const drawable = one.row === "drawable";
      const row: FeatureDef = {
        ...base,
        mandatory: true,
        ...(drawable ? {} : { config: one.row.startsWith("unknown") ? { type: "exotic" } : {} }),
        ...(hidden ? { rules: hide } : {}),
      };
      const rows = [...FEATURES, row];
      const { srv, slow, release } = held({ ...DRAWABLE, w: entries.old });
      const form = hook(slow, { features: [...FEATURES, base] });
      const { result } = form;
      const answered = async (): Promise<void> => {
        await act(async () => release());
        await waitFor(() => expect(result.current.saving).toBe(false));
      };
      await seeded(result);
      act(() => result.current.setFeature("w", read(entries.new)));
      act(() => result.current.save());
      await waitFor(() => expect(saves(srv)).toHaveLength(1));
      const value = read(entries[one.holds]);
      act(() => result.current.setFeature("w", value));
      if (one.answers === "before") await answered();
      await moveTo(form, "other", rows);
      if (one.answers === "after") await answered();

      const blank = entries[one.holds].value === null || entries[one.holds].value === "";
      const check = async (shown: boolean): Promise<void> => {
        const body = (await saveNow(result, srv))["features_draft"] as FeaturesDto;
        const sent = body["w"];
        const named = result.current.droppedOnCategoryChange.includes("w");
        expect(named && sent !== undefined).toBe(false);
        if (blank) expect(named).toBe(false);
        else if (shown) expect(sent !== undefined || named).toBe(true);
        if (!shown) expect(sent).toBeUndefined();
        if (sent !== undefined) {
          // An unknown type wraps a changed answer; an untouched one goes as it was.
          expect([JSON.stringify(sent.value), JSON.stringify(read(sent))]).toContain(
            JSON.stringify(value)
          );
        }
        if (drawable) return;
        if (blank) expect(sent).toBeUndefined();
        expect(notice(result.current, rows, srv).includes("stays as it is")).toBe(sent !== undefined);
        expect(result.current.undrawableBlocking?.map((each) => each.slug)).toEqual(
          shown && sent === undefined ? ["w"] : []
        );
      };
      act(() => result.current.setFeature("power", 901));
      await check(!hidden);
      act(() => result.current.setFeature("brand", ["makita"]));
      await check(!hidden);
      if (!hidden) return;
      act(() => result.current.setFeature("power", undefined));
      await check(true);
    });
  });
});

describe("a host that saves whenever the values change", () => {
  it.each(["save", "saveSoon"] as const)("%s runs once per change", async (how) => {
    const srv = server();
    const { result, unmount } = renderHook(
      () => {
        const bag = useListingComposer({ listingId: 42, features: FEATURES, images: GALLERY });
        const run = bag[how];
        const { available } = bag.saveGate;
        const { values } = bag;
        useEffect(() => {
          if (!available) return undefined;
          const timer = setTimeout(run, 10);
          return () => clearTimeout(timer);
          // eslint-disable-next-line react-hooks/exhaustive-deps -- the host under test reacts to the values alone
        }, [values]);
        return bag;
      },
      {
        wrapper: ({ children }: { children: ReactNode }): ReactNode => (
          <TestProviders server={srv}>{children}</TestProviders>
        ),
      }
    );
    const settle = (): Promise<void> =>
      act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 300));
      });
    await seeded(result);
    await settle();
    expect(saves(srv)).toHaveLength(1);
    const { values } = result.current;
    await saveNow(result, srv);
    expect(result.current.values).toBe(values);
    act(() => result.current.setFeature("power", 1000));
    await settle();
    expect(saves(srv)).toHaveLength(3);
    expect(saves(srv).at(-1)?.["features_draft"]).toMatchObject({ power: { value: 1000 } });
    unmount();
  });
});

describe("seeding and pointing", () => {
  it("keeps the published answers while the draft half has none", async () => {
    const dao = [
      { slug: "weight", name: "Weight", type: "convertible_unit", value: 5, unit: "kg" },
    ];
    const srv = mockServer({
      "/listings/42/": { body: { ...detail({ id: 42 }), features: dao } },
      "/listings/42/draft/": { body: stored({}) },
      "/listings/42/save-draft/": { body: stored({}) },
    });
    const { result } = hook(srv, { features: [{ slug: "weight", name: "Weight", config: {} }] });
    await seeded(result);
    expect((await saveNow(result, srv))["features_draft"]).toEqual({
      weight: expect.objectContaining({ type: "convertible_unit", value: 5 }) as unknown,
    });
  });

  it("names a row whose rules do not parse, typed or not", async () => {
    for (const config of [{}, { type: "string" }, { type: "exotic" }]) {
      const row = { slug: "x", name: "Row", config, rules: [{ effect: "nope" }] } as unknown as FeatureDef;
      const { result, unmount } = hook(server(stored(DRAWABLE)), {
        features: [...FEATURES, row],
        images: GALLERY,
        category: "tools",
      });
      await seeded(result);
      expect(result.current.undrawableBlocking?.map((one) => one.slug)).toEqual(["x"]);
      expect(result.current.publishGate.block?.code).toBe(
        LISTINGS_I18N_KEYS.composeBlockedUnsupportedType
      );
      expect(result.current.firstUnsatisfied).toBe("x");
      unmount();
    }
  });

  it("takes the person to the refusal of a photo, and announces it once", async () => {
    mount(server(stored(DRAWABLE)), FEATURES, {
      gallerySlot: <button type="button">Add a photo</button>,
      images: bagOf("image/a", "blob:x"),
    });
    await screen.findByTestId("listings-composer-discard-images");
    const spoken = (): string =>
      document.querySelector("[data-stapel-reveal-announcer]")?.textContent ?? "";
    await waitFor(() => expect(spoken()).toContain("Some photos cannot be attached"));
    const region = document.querySelector("[data-stapel-reveal-announcer]") as HTMLElement;
    expect(region.getAttribute("aria-live")).toBe("polite");
    region.textContent = "";
    fireEvent.change(screen.getByTestId("listings-composer-title"), { target: { value: "New" } });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 120));
    });
    expect(spoken()).toBe("");
    fireEvent.click(screen.getByTestId("listings-composer-goto-missing"));
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByTestId("listings-composer-discard-images"))
    );
  });

  it("does not print the staff-only cell of a group", async () => {
    const group = {
      slug: "g",
      name: "Group",
      config: {
        type: "group",
        fields: [{ slug: "c", name: "Child", visibility: "staff", config: { type: "exotic" } }],
      },
    } as unknown as FeatureDef;
    mount(server(stored({ g: { type: "group", value: [{ c: "Secret note" }] } })), [group]);
    await waitFor(() =>
      expect(screen.getByTestId("listings-composer-details").textContent).toContain(
        "has a saved answer"
      )
    );
    expect(document.body.textContent).not.toContain("Secret note");
  });
});
