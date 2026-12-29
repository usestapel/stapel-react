/** Submission: the category decides the form, and every block names itself. */
import { useState } from "react";
import type { ReactElement } from "react";
import { Segmented, Select } from "antd";
import { defineDemo } from "@stapel/showcase";
import { actionAvailable, actionBlocked, useT } from "@stapel/core";
import type { FeatureDef } from "@stapel/attributes-react";
import { ListingComposerPage } from "../src/default/index.js";
import type { ComposerLocationPickerProps } from "../src/default/index.js";
import { ListingsDemoHarness } from "./_harness.js";
import type { DemoHandlers } from "./_harness.js";
import { LISTINGS_I18N_KEYS } from "../src/index.js";

/**
 * A category's schema as `GET /categories/{id}/features/` sends it — config
 * VERBATIM, with no defaults filled in. That is not a simplification: the
 * serializer really does return `obj.config` untouched, so every reader has
 * to know its own type defaults (spec §13.2, note 1).
 */
const FEATURES: readonly FeatureDef[] = [
  {
    slug: "brand",
    name: "Brand",
    mandatory: true,
    group: "About the tool",
    config: {
      type: "select",
      options: [
        { value: "demo.brand.bosch", label: "demo.brand.bosch" },
        { value: "demo.brand.makita", label: "demo.brand.makita" },
      ],
      maxSelected: 1,
    },
  },
  {
    slug: "condition",
    name: "Condition",
    group: "About the tool",
    config: {
      type: "select",
      options: [
        { value: "demo.condition.used", label: "demo.condition.used" },
        { value: "demo.condition.new", label: "demo.condition.new" },
      ],
      maxSelected: 1,
    },
  },
  {
    slug: "power",
    name: "Power",
    group: "About the tool",
    config: { type: "int", min: 0, max: 5000, postfix: "W" },
  },
  // The plumbing an imported catalogue brings with it: optional, uninteresting
  // to a person selling one drill, and four to seven fields tall on a real
  // leaf. Folded away under its own heading — the shape `groupCollapse="auto"`
  // exists for.
  {
    slug: "parcel_weight",
    name: "Weight (for delivery)",
    group: "Delivery",
    config: { type: "float", min: 0, max: 50, precision: 1, postfix: "kg" },
  },
  {
    slug: "parcel_length",
    name: "Length (for delivery)",
    group: "Delivery",
    config: { type: "int", min: 0, max: 500, postfix: "cm" },
  },
];

const UNDRAWABLE: readonly FeatureDef[] = [
  ...FEATURES,
  { slug: "size_grid", name: "Size grid", mandatory: true, config: { type: "size_grid" } },
];

/** The same category with a row that names no type, as a stored listing meets
 * it: both rows are answered and neither can be edited here. */
const KEPT_ROWS: readonly FeatureDef[] = [
  { slug: "warranty", name: "Warranty", config: {} },
  ...UNDRAWABLE,
];

const HANDLERS: DemoHandlers = {
  "/listings/": {
    id: 42,
    category_id: "tools/power",
    status: "draft",
    moderation_status: "pending",
    geohash_draft: "",
    created_at: "",
    updated_at: "",
  },
};

const STORED_ROW = {
  id: 42,
  category_id: "tools/power",
  status: "draft",
  moderation_status: "pending",
  created_at: "",
  updated_at: "",
};

/** One listing as its two reads answer it. The draft route comes first: the
 * router takes the first suffix that fits. */
const EDIT_HANDLERS: DemoHandlers = {
  "/listings/42/draft/": {
    ...STORED_ROW,
    title_draft: "Bosch GSB 1200 drill",
    description_draft: "Barely used, one owner. Two batteries and a case.",
    price_draft: "120.00",
    currency: "EUR",
    images_draft: ["image/9f2c1a"],
    features_draft: {
      brand: { type: "select", value: ["demo.brand.bosch"] },
      power: { type: "int", value: 900 },
      warranty: { type: "string", value: "12 months" },
      size_grid: { type: "size_grid", value: { rows: [[38, 24.5]] } },
    },
  },
  "/listings/42/": { ...STORED_ROW, title: "", description: "", images: [], features: [] },
};

/** The container's `<CategoryPickerField>` from `@stapel/categories-react`,
 * stood in for: L2 pairs do not import each other and a demo may not either. */
function DemoCategoryPicker(props: {
  value: string;
  setCategory: (id: string) => void;
}): ReactElement {
  const t = useT();
  return (
    <Select
      value={props.value === "" ? null : props.value}
      placeholder={t("demo.category.placeholder")}
      style={{ width: "100%" }}
      data-testid="demo-category-picker"
      options={[
        { value: "tools/power", label: "Tools / Power tools" },
        { value: "tools/hand", label: "Tools / Hand tools" },
      ]}
      onChange={props.setCategory}
    />
  );
}

/** The container's `<LocationPickerField>` from `@stapel/geo-react`, stood in
 * for by the two buttons a map would offer. Same `{ value, onChange }`
 * contract, so the real one drops in through the adapter documented on
 * {@link ComposerLocationPickerProps}. */
function DemoLocationPicker(props: ComposerLocationPickerProps): ReactElement {
  return (
    <Segmented
      value={props.value.address ?? ""}
      data-testid="demo-location-picker"
      options={[
        { value: "", label: "Not set" },
        { value: "Kazan", label: "Kazan" },
        { value: "Moscow", label: "Moscow" },
      ]}
      onChange={(next) => {
        const city = String(next);
        props.onChange(
          city === "Kazan"
            ? { lat: 55.7961, lon: 49.1064, address: "Kazan" }
            : city === "Moscow"
              ? { lat: 55.7558, lon: 37.6173, address: "Moscow" }
              : { lat: null, lon: null }
        );
      }}
    />
  );
}

function DemoCurrencyPicker(props: {
  value: string;
  setCurrency: (code: string) => void;
}): ReactElement {
  return (
    <Segmented
      value={props.value}
      data-testid="demo-currency-picker"
      options={["RUB", "EUR", "USD"]}
      onChange={(next) => {
        props.setCurrency(String(next));
      }}
    />
  );
}

/** A stand-in for `@stapel/cdn-react`'s `<MediaGalleryField bag>`. */
function DemoGallery(props: { tiles: number }): ReactElement {
  return (
    <div
      data-testid="demo-gallery"
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fill, minmax(6rem, 1fr))",
        gap: 8,
      }}
    >
      {Array.from({ length: props.tiles }, (_, index) => (
        <div
          key={index}
          style={{
            aspectRatio: "1 / 1",
            border: "1px dashed currentColor",
            opacity: 0.4,
            borderRadius: 8,
          }}
        />
      ))}
    </div>
  );
}

/** Everything wired, the way a scaffolded storefront mounts it. */
function Wired(): ReactElement {
  const [category, setCategory] = useState("tools/power");
  return (
    <ListingsDemoHarness handlers={HANDLERS}>
      <ListingComposerPage
        features={FEATURES}
        category={category}
        onCategoryChange={setCategory}
        renderCategoryPicker={(slot) => (
          <DemoCategoryPicker value={slot.value} setCategory={slot.setCategory} />
        )}
        renderCurrencyPicker={(slot) => (
          <DemoCurrencyPicker value={slot.value} setCurrency={slot.setCurrency} />
        )}
        locationPicker={DemoLocationPicker}
        gallerySlot={<DemoGallery tiles={3} />}
        images={{ refs: ["image/9f2c1a"], settled: actionAvailable() }}
      />
    </ListingsDemoHarness>
  );
}

/** Nothing wired: four named slots, and not one improvised control. */
function Unwired(): ReactElement {
  return (
    <ListingsDemoHarness handlers={HANDLERS}>
      {/* `slotVisibility="visible"` because the showcase is a PRODUCTION
          build: in production an unfilled slot is nothing at all — and so is
          its label, since this pass — so the story that documents the named
          placeholders has to ask for the development view explicitly. */}
      <ListingComposerPage features={[]} slotVisibility="visible" />
    </ListingsDemoHarness>
  );
}

function PhotosInFlight(): ReactElement {
  const [category, setCategory] = useState("tools/power");
  return (
    <ListingsDemoHarness handlers={HANDLERS}>
      <ListingComposerPage
        features={FEATURES}
        category={category}
        onCategoryChange={setCategory}
        renderCategoryPicker={(slot) => (
          <DemoCategoryPicker value={slot.value} setCategory={slot.setCategory} />
        )}
        locationPicker={DemoLocationPicker}
        gallerySlot={<DemoGallery tiles={1} />}
        images={{
          refs: [],
          settled: actionBlocked(LISTINGS_I18N_KEYS.composeBlockedPhotosPending),
        }}
      />
    </ListingsDemoHarness>
  );
}

function UnsupportedType(): ReactElement {
  const [category, setCategory] = useState("tools/power");
  return (
    <ListingsDemoHarness handlers={HANDLERS}>
      <ListingComposerPage
        features={UNDRAWABLE}
        category={category}
        onCategoryChange={setCategory}
        renderCategoryPicker={(slot) => (
          <DemoCategoryPicker value={slot.value} setCategory={slot.setCategory} />
        )}
        locationPicker={DemoLocationPicker}
        gallerySlot={<DemoGallery tiles={2} />}
        images={{ refs: ["image/9f2c1a"], settled: actionAvailable() }}
      />
    </ListingsDemoHarness>
  );
}

/** Reopening a listing whose answers this build can only keep. */
function KeptAnswers(): ReactElement {
  return (
    <ListingsDemoHarness handlers={EDIT_HANDLERS}>
      <ListingComposerPage
        listingId={42}
        features={KEPT_ROWS}
        renderCategoryPicker={(slot) => (
          <DemoCategoryPicker value={slot.value} setCategory={slot.setCategory} />
        )}
        gallerySlot={<DemoGallery tiles={1} />}
        images={{ refs: ["image/9f2c1a"], settled: actionAvailable() }}
      />
    </ListingsDemoHarness>
  );
}

function InvalidPhoto(): ReactElement {
  return (
    <ListingsDemoHarness handlers={EDIT_HANDLERS}>
      <ListingComposerPage
        listingId={42}
        features={FEATURES}
        renderCategoryPicker={(slot) => (
          <DemoCategoryPicker value={slot.value} setCategory={slot.setCategory} />
        )}
        gallerySlot={<DemoGallery tiles={2} />}
        images={{
          refs: ["image/9f2c1a", "https://photos.example/drill.jpg"],
          settled: actionAvailable(),
        }}
      />
    </ListingsDemoHarness>
  );
}

export default defineDemo({
  id: "listings.composer",
  title: "Listing composer",
  description:
    "The submission screen, where five contracts meet through four slots: the category picker and its schema (@stapel/categories-react), the location picker (@stapel/geo-react), the currency vocabulary, and the photo grid whose upload bag's refs ARE images_draft and whose settled gates the submit (@stapel/cdn-react). An UNFILLED slot renders its own name and nothing else — the composer will not ask a seller for a numeric category id, a currency code or a pair of decimal coordinates, which is what it used to do. The variants show three of the eight reasons the publish button can be off: photos in flight, a photo that cannot be sent, and a required detail this build has no editor for.",
  component: ListingComposerPage,
  covers: ["ListingComposer"],
  tokens: ["surface-raised"],
  variants: {
    default: {
      viewport: "phone",
      step: "editing_all_slots_filled",
      description: "The screen a wired container mounts.",
      render: () => <Wired />,
    },
    unwired: {
      viewport: "phone",
      step: "choosing_category_slots_empty",
      description:
        "Nothing wired, shown as a developer sees it: four named placeholders where four invented controls used to be. In production the placeholder AND its label are absent — a labelled void is a promise of a control that never comes.",
      render: () => <Unwired />,
    },
    "kept-answers": {
      viewport: "phone",
      step: "editing_kept_answers",
      description:
        "A stored listing with answers this build cannot draw. They are shown as kept, go back untouched on every save, and do not hold the publish.",
      render: () => <KeptAnswers />,
    },
    "invalid-photo": {
      viewport: "phone",
      step: "editing_invalid_photo",
      description:
        "The host handed over a photo that is not a CDN reference. The gallery is not sent, and the field and the button say so.",
      render: () => <InvalidPhoto />,
    },
    "photos-in-flight": {
      viewport: "phone",
      step: "editing_photos_pending",
      description:
        "An upload still running — publish is off and says which of the eight reasons it is.",
      render: () => <PhotosInFlight />,
    },
    "unsupported-type": {
      viewport: "desktop",
      step: "editing_unsupported_type",
      description:
        "A required detail of a type this build has no editor for: the row and the button both say why the listing cannot be published from here.",
      render: () => <UnsupportedType />,
    },
  },
});
