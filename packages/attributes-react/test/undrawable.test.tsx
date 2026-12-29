/**
 * The rows nothing here can draw: their answer goes back whole, is shown only
 * in words, and holds the submit only while a required one is owed.
 */
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { I18nProvider, createI18n } from "@stapel/core";
import {
  blockingUndrawableFeatures,
  fromFeaturesDto,
  readableAnswer,
  registerAttributesI18n,
  registerValueEditor,
  toFeaturesDto,
  unregisterValueEditor,
  unsupportedTypeGate,
  useFeatureFields,
} from "../src/index.js";
import type { FeatureDef, FeaturesDto, Rule } from "../src/index.js";
import { BUILTIN_VALUE_EDITOR_TYPES, FeatureFields } from "../src/default/index.js";
import { featureControlId } from "../src/default/FeatureFields.js";
import { CONVERTIBLE_FEATURE, INT_FEATURE, STRING_FEATURE, UNKNOWN_TYPE_FEATURE, UNTYPED_FEATURE_DEF, feature } from "./fixtures.js";

afterEach(() => {
  cleanup();
  unregisterValueEditor("size_grid");
});

const STORED: FeaturesDto = {
  broken: { type: "string", value: "12 months" },
  size_grid: { type: "size_grid", value: { rows: [[38, 24.5]] }, system: "eu" },
};
const ANSWERS = { broken: "12 months", size_grid: { rows: [[38, 24.5]] } };
const ROWS = [UNTYPED_FEATURE_DEF, UNKNOWN_TYPE_FEATURE];

function wrap(node: ReactNode): ReactElement {
  const i18n = createI18n({ locale: "en" });
  registerAttributesI18n(i18n);
  return <I18nProvider i18n={i18n}>{node}</I18nProvider>;
}

describe("toFeaturesDto with the stored payload", () => {
  it("returns untouched entries whole, and only for rows nobody could edit", () => {
    expect(toFeaturesDto(ROWS, ANSWERS, { stored: STORED })).toEqual(STORED);
    const plain = { title: { type: "string", value: "Golf", note: "x" } };
    expect(toFeaturesDto([STRING_FEATURE], { title: "Golf" }, { stored: plain })).toEqual({
      title: { type: "string", value: "Golf" },
    });
  });

  it("does not resurrect an answer the form has cleared or replaced", () => {
    expect(toFeaturesDto(ROWS, { size_grid: [1] }, { stored: STORED })).toEqual({
      size_grid: { type: "size_grid", value: [1] },
    });
  });

  it("treats a type with a registered editor as editable", () => {
    registerValueEditor("size_grid", () => null);
    expect(toFeaturesDto(ROWS, ANSWERS, { stored: STORED })["size_grid"]).toEqual({
      type: "size_grid",
      value: ANSWERS.size_grid,
    });
  });
});

describe("readableAnswer", () => {
  const read = (type: string | undefined, value: unknown, config = {}, extra = {}) =>
    readableAnswer(
      feature("x", type === undefined ? config : { type, ...config }),
      { type: type ?? "string", value, ...extra }
    );

  it("speaks what has words", () => {
    expect(read(undefined, "12 months")).toBe("12 months");
    expect(read("string", "used")).toBe("used");
    expect(read("exotic", 42)).toBe("42");
    expect(read("exotic", ["Red wine", 3])).toBe("Red wine, 3");
    expect(read("select", ["a"], { options: [{ value: "a", label: "Alder" }] })).toBe("Alder");
    expect(read("ref_select", ["apple"], {}, { labels: ["Apple"] })).toBe("Apple");
  });

  it("says nothing about data, codes and ids", () => {
    for (const value of [
      { rows: [1] },
      [{ a: 1 }],
      '{"a":1}',
      "size-grid.eu",
      "a_b",
      "9f2c1a9f2c1a9f2c1a",
      1_790_000_000,
      "",
      null,
    ]) {
      expect(read("exotic", value), JSON.stringify(value)).toBeUndefined();
    }
    expect(read("exotic", "used")).toBeUndefined();
    expect(read("select", ["a"])).toBeUndefined();
    expect(read("ref_select", ["apple"])).toBeUndefined();
  });
});

describe("what holds the submit", () => {
  const required: FeatureDef = { ...UNKNOWN_TYPE_FEATURE, mandatory: true };
  const broken: FeatureDef = {
    ...STRING_FEATURE,
    rules: [{ effect: "nope" }] as unknown as readonly Rule[],
  };
  const blocking = (rows: readonly FeatureDef[], answers?: Record<string, unknown>) =>
    blockingUndrawableFeatures(rows, BUILTIN_VALUE_EDITOR_TYPES, {
      ...(answers === undefined ? {} : { answers }),
    }).map((one) => one.slug);

  it("a required row without an answer, and rules that do not parse", () => {
    expect(blocking([INT_FEATURE, UNTYPED_FEATURE_DEF, required], {})).toEqual(["size_grid"]);
    expect(blocking([required], ANSWERS)).toEqual([]);
    expect(blocking([broken], { title: "Golf" })).toEqual(["title"]);
    expect(blocking([{ ...broken, config: {} }], {})).toEqual(["title"]);
  });

  it("every undrawable row, for a caller that gives no answers", () => {
    expect(blocking([UNTYPED_FEATURE_DEF, UNKNOWN_TYPE_FEATURE])).toEqual(["broken", "size_grid"]);
    expect(unsupportedTypeGate(ROWS, BUILTIN_VALUE_EDITOR_TYPES).available).toBe(false);
  });

  it("the hook sends the stored entry back and blocks only on the owed row", () => {
    const { result } = renderHook(
      () =>
        useFeatureFields({
          features: [UNTYPED_FEATURE_DEF, required],
          initialValues: ANSWERS,
          stored: STORED,
          editorTypes: BUILTIN_VALUE_EDITOR_TYPES,
        }),
      { wrapper: ({ children }: { children: ReactNode }) => wrap(children) }
    );
    expect(result.current.dto).toEqual(STORED);
    expect(result.current.submit.available).toBe(true);
    act(() => result.current.setValue("size_grid", undefined));
    expect(result.current.submit.available).toBe(false);
  });
});

describe("the notice", () => {
  const draw = (
    row: FeatureDef,
    values: Record<string, unknown>,
    more: Partial<Parameters<typeof FeatureFields>[0]> = {}
  ): HTMLElement => {
    render(
      wrap(
        <FeatureFields features={[row]} values={values} stored={STORED} onChange={() => {}} {...more} />
      )
    );
    return screen.getByTestId("attributes-unsupported-type");
  };

  it("carries the row's control id, name and readable answer", () => {
    const notice = draw(UNTYPED_FEATURE_DEF, ANSWERS);
    expect(notice.id).toBe(featureControlId("broken"));
    expect(notice.textContent).toContain("Saved answer: 12 months");
    expect(notice.textContent).toContain("stays as it is");
  });

  it("admits an answer it cannot put in words, and prints none of it", () => {
    const text = draw(UNKNOWN_TYPE_FEATURE, ANSWERS).textContent ?? "";
    expect(text).toContain("has a saved answer");
    expect(text).not.toMatch(/rows|24\.5|size_grid/);
  });

  it("does not show a staff-only answer to its author", () => {
    const staff = feature("broken", { visibility: "staff" });
    const text = draw({ ...staff, visibility: "staff" } as FeatureDef, ANSWERS).textContent ?? "";
    expect(text).not.toContain("12 months");
  });

  it("shows the server's own refusal of a kept answer", () => {
    const notice = draw(UNTYPED_FEATURE_DEF, ANSWERS, {
      errors: { broken: { code: "error.400.feature_invalid_type", params: {} } as never },
    });
    expect(notice.querySelector('[data-testid="attributes-undrawable-error"]')).not.toBeNull();
  });

  it("says why a required row cannot be sent from here, once", () => {
    const text =
      draw({ ...UNKNOWN_TYPE_FEATURE, mandatory: true }, {}, {
        errors: {
          size_grid: { code: "error.400.feature_mandatory_missing", params: {} } as never,
        },
      }).textContent ?? "";
    expect(text).toContain("cannot be sent from this page");
    expect(text.match(/required/gi)).toHaveLength(1);
  });
});

describe("a row without a type keeps the answer of every type", () => {
  const ENTRIES: readonly (readonly [string, FeaturesDto[string], string | undefined])[] = [
    ["string", { type: "string", value: "12 months" }, "12 months"],
    ["int", { type: "int", value: 0 }, "0"],
    ["float", { type: "float", value: 1.5 }, "1.5"],
    ["bool", { type: "bool", value: false }, "No"],
    ["select", { type: "select", value: ["a"] }, undefined],
    ["hierarchical_select", { type: "hierarchical_select", value: ["a", "b"] }, undefined],
    ["date", { type: "date", value: 1_560_556_800 }, "2019"],
    ["hex_color", { type: "hex_color", value: { simple: "red", hex: "#ff0000" } }, undefined],
    ["convertible_unit", { type: "convertible_unit", value: 5, unit: "kg", note: 1 }, "5"],
    ["convertible_unit, no unit", { type: "convertible_unit", value: 5 }, "5"],
    ["convertible_unit, null unit", { type: "convertible_unit", value: 5, unit: null }, "5"],
    ["ref_select", { type: "ref_select", value: ["apple"], labels: ["Apple"] }, "Apple"],
    ["ref_hierarchical_select", { type: "ref_hierarchical_select", value: ["a"], labels: ["A"] }, "A"],
    ["group", { type: "group", value: [{ a: 1 }] }, undefined],
    ["unknown", { type: "size_grid", value: { rows: [] }, system: "eu" }, undefined],
  ];

  it.each(ENTRIES)("%s", (_name, entry, words) => {
    const stored: FeaturesDto = { broken: entry };
    const values = fromFeaturesDto(stored);
    expect(toFeaturesDto([UNTYPED_FEATURE_DEF], values, { stored })).toEqual(stored);
    render(
      wrap(
        <FeatureFields
          features={[UNTYPED_FEATURE_DEF]}
          values={values}
          stored={stored}
          onChange={() => {}}
        />
      )
    );
    const text = screen.getByTestId("attributes-unsupported-type").textContent ?? "";
    expect(text).toContain("stays as it is");
    const shown = screen.queryByTestId("attributes-undrawable-value")?.textContent;
    if (words === undefined) expect(shown).toBeUndefined();
    else expect(shown).toContain(words);
  });
});

describe("the notice says what the body does", () => {
  it("promises nothing for an answer the row cannot carry", () => {
    render(
      wrap(
        <FeatureFields
          features={[{ ...UNTYPED_FEATURE_DEF, mandatory: true }]}
          values={{ broken: "24 months" }}
          stored={STORED}
          onChange={() => {}}
        />
      )
    );
    const text = screen.getByTestId("attributes-unsupported-type").textContent ?? "";
    expect(text).not.toContain("stays as it is");
    expect(text).toContain("cannot be sent from this page");
  });

  it("and the hook holds the submit over it", () => {
    const { result } = renderHook(
      () =>
        useFeatureFields({
          features: [{ ...UNTYPED_FEATURE_DEF, mandatory: true }],
          initialValues: { broken: "24 months" },
          stored: STORED,
          editorTypes: BUILTIN_VALUE_EDITOR_TYPES,
        }),
      { wrapper: ({ children }: { children: ReactNode }) => wrap(children) }
    );
    expect(result.current.submit.block?.code).toBe("attributes.submit.blocked.unsupported_type");
  });
});

it("readableAnswer never words a staff-only value", () => {
  const staff = { ...UNTYPED_FEATURE_DEF, visibility: "staff" } as FeatureDef;
  expect(readableAnswer(staff, { type: "string", value: "12 months" })).toBeUndefined();
});

describe("a unit without a number is no answer", () => {
  const broken: FeatureDef = {
    ...CONVERTIBLE_FEATURE,
    slug: "broken",
    rules: [{ effect: "nope" }] as unknown as readonly Rule[],
  };
  const ROWS_FOR_IT: readonly (readonly [string, FeatureDef])[] = [
    ["without a type", UNTYPED_FEATURE_DEF],
    ["of an unknown type", { ...UNKNOWN_TYPE_FEATURE, slug: "broken" }],
    ["whose rules do not parse", broken],
  ];
  const ENTRIES: readonly FeaturesDto[string][] = [
    { type: "convertible_unit", value: null, unit: "kg" },
    { type: "convertible_unit", value: "", unit: "kg" },
    { type: "convertible_unit", unit: "kg" } as unknown as FeaturesDto[string],
  ];

  it.each(ROWS_FOR_IT)("in a row %s", (_name, row) => {
    for (const entry of ENTRIES) {
      const stored: FeaturesDto = { broken: entry };
      const required = { ...row, mandatory: true };
      const { result, unmount } = renderHook(
        () =>
          useFeatureFields({
            features: [required],
            initialValues: fromFeaturesDto(stored),
            stored,
            editorTypes: BUILTIN_VALUE_EDITOR_TYPES,
          }),
        { wrapper: ({ children }: { children: ReactNode }) => wrap(children) }
      );
      expect(result.current.submit.available).toBe(false);
      unmount();
      render(
        wrap(
          <FeatureFields
            features={[row]}
            values={fromFeaturesDto(stored)}
            stored={stored}
            onChange={() => {}}
          />
        )
      );
      expect(screen.getByTestId("attributes-unsupported-type").textContent).not.toMatch(
        /saved answer|stays as it is/i
      );
      cleanup();
    }
  });

  it("while zero is one, and a drawable row keeps the chosen unit", () => {
    const zero: FeaturesDto = { broken: { type: "convertible_unit", value: 0, unit: "kg" } };
    expect(toFeaturesDto([UNTYPED_FEATURE_DEF], fromFeaturesDto(zero), { stored: zero })).toEqual(zero);
    expect(toFeaturesDto([CONVERTIBLE_FEATURE], { length: { unit: "ft" } })["length"]).toEqual({
      type: "convertible_unit",
      unit: "ft",
    });
  });
});
