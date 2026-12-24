/**
 * `<EmptyExits>` — the way out of a search that found nothing.
 *
 * ## What it replaces
 *
 * One sentence. "Nothing matches this search." — and then the page stopped:
 * fifteen filter chips above it, a location the person never chose, and no
 * control that widens anything. Measured on a live board where 2924
 * leaves out of 2924 were empty, that sentence was the terminal state of the
 * whole catalogue — and the two constraints most likely to have caused it (a
 * 25 km radius the page applied on its own, and the narrowest segment of the
 * category path) were exactly the two the person had never typed.
 *
 * ## The exits are derived, never invented
 *
 * Every button is built out of state this pair already owns, and is drawn only
 * when pressing it changes the search. In order, gentlest first:
 *
 *  - **clear all filters** — only where there are several, and it counts the
 *    filters alone, because `clearAll` keeps the text, the place and the
 *    category. One filter is dropped by its own name instead.
 *  - **widen the radius** — multiply `geo.radiusKm`. Offered only when a
 *    radius is actually applied.
 *  - **search everywhere** — drop the geo constraint entirely.
 *  - **up a level** — drop the last segment of `category=`. The pair holds
 *    the path, so this needs no tree; what it cannot do is NAME the parent,
 *    which is why the label is "the level above" and not a guess.
 *  - **the whole catalogue** — drop the category. Not offered where the page
 *    supplies it (`canClearCategory`): the default would come straight back.
 *  - **clear the query** — after the rest, because the words are what the
 *    person came with. Not offered where the page supplies them.
 *  - **drop one filter** — one button per facet slug and per range, last when
 *    there are several. "The narrowest filter" is not a thing this pair can
 *    rank, so it offers each separately and lets the person pick.
 *
 * The first one drawn is the accent button; the others are quiet.
 *
 * ## Siblings come from the host
 *
 * "Show me the neighbouring sections, with their counts" is the exit a buyer
 * most wants and the one this package must not build: walking the tree is
 * `categories-react`'s job and the counts are the server's. So it is a SLOT
 * (`renderExtra`), rendered above the derived exits — the host that already
 * draws the category picker has the tree in hand, and a host that fills
 * nothing still gets every exit above.
 *
 * ## Nothing to offer is a valid answer
 *
 * A search with no words, filter, place or category has no exit to offer, and
 * this renders nothing under the sentence. A row of disabled buttons would
 * be worse than the sentence.
 */
import { createContext, useContext } from "react";
import type { Context, CSSProperties, ReactElement, ReactNode } from "react";
import { Button, Flex, Typography, theme as antdTheme } from "antd";
import { useT } from "@stapel/core";
import { spacing } from "@stapel/tokens";
import type { FeatureDef } from "@stapel/attributes-react";
import { featureName } from "@stapel/attributes-react";
import { useSearchState } from "../headless/SearchStateProvider.js";
import { SEARCH_I18N_KEYS } from "../i18n/keys.js";

/**
 * How much wider "widen the radius" makes it.
 *
 * Four, not two: doubling a 25 km radius covers four times the area and
 * usually still nothing on a thin board, so the person taps the same button
 * three times. Four times the radius is sixteen times the area — one tap
 * that visibly changes the answer, which is what makes it an exit rather
 * than a nudge.
 */
export const RADIUS_WIDEN_FACTOR = 4;

export interface EmptyExitsProps {
  /** The category schema, for naming an applied filter the way its chip does. */
  readonly categoryFeatures?: readonly FeatureDef[];
  /**
   * The host's own exits — sibling sections with their counts, most usefully.
   * Rendered first, above the derived ones.
   */
  readonly renderExtra?: () => ReactNode;
}

/** Told that an exit was pressed. `<SearchResultsPane>` provides it around its
 * empty state, to move focus off a button that is about to leave. */
export const ExitPressedContext: Context<(() => void) | null> = createContext<
  (() => void) | null
>(null);

/**
 * A label is as long as the filter's name. The button wraps it, a single long
 * word included: a button that keeps one line is wider than a phone, and a
 * centred row pushes the excess past both edges. Height follows the text, with
 * the theme's control height as the floor (the 44px touch target on phones).
 */
const EXIT_BUTTON: CSSProperties = {
  maxInlineSize: "100%",
  blockSize: "auto",
  whiteSpace: "normal",
  overflowWrap: "anywhere",
  textAlign: "center",
  paddingBlock: spacing[1],
};

/** A column of advice and buttons, not a line across a wide page. */
const EXITS: CSSProperties = {
  maxInlineSize: 480,
  marginInline: "auto",
  marginBlockEnd: spacing[6],
};
const CENTRED: CSSProperties = { textAlign: "center" };

/** One exit, resolved to its label and the state change it performs. */
interface Exit {
  readonly id: string;
  readonly label: string;
  readonly apply: () => void;
}

/** The parent of a `root/leaf` path, or `undefined` at the root. */
export function parentCategory(category: string | undefined): string | undefined {
  if (category === undefined) return undefined;
  const parts = category.split("/").filter((part) => part.length > 0);
  if (parts.length <= 1) return undefined;
  return parts.slice(0, -1).join("/");
}

export function EmptyExits(props: EmptyExitsProps): ReactElement | null {
  const t = useT();
  const onExit = useContext(ExitPressedContext);
  const { token } = antdTheme.useToken();
  const {
    state,
    activeFilters,
    canClearText,
    canClearCategory,
    setCategory,
    setGeo,
    setFilter,
    setRange,
    clearAll,
    patch,
  } = useSearchState();

  const bySlug = new Map<string, FeatureDef>();
  for (const feature of props.categoryFeatures ?? []) bySlug.set(feature.slug, feature);
  const nameOf = (slug: string): string => {
    const feature = bySlug.get(slug);
    return feature === undefined ? slug : t(featureName(feature));
  };

  const drops: Exit[] = [];
  const dropExit = (kind: string, slug: string, apply: () => void): void => {
    drops.push({
      id: `${kind}:${slug}`,
      label: t(SEARCH_I18N_KEYS.emptyDropFilter, { name: nameOf(slug) }),
      apply,
    });
  };
  for (const slug of Object.keys(state.filters)) {
    if ((state.filters[slug] ?? []).length === 0) continue;
    dropExit("filter", slug, () => {
      setFilter(slug, []);
    });
  }
  for (const slug of Object.keys(state.ranges)) {
    dropExit("range", slug, () => {
      setRange(slug, null);
    });
  }

  const several = drops.length > 1;
  const exits: Exit[] = several
    ? [
        {
          id: "clear",
          label: t(SEARCH_I18N_KEYS.facetsClearAll, { count: activeFilters }),
          apply: clearAll,
        },
      ]
    : [...drops];

  const geo = state.geo;
  if (geo !== undefined && geo.kind === "center" && geo.radiusKm !== undefined) {
    const wider = Math.round(geo.radiusKm * RADIUS_WIDEN_FACTOR);
    exits.push({
      id: "widen",
      label: t(SEARCH_I18N_KEYS.emptyWidenRadius, { km: wider }),
      apply: () => {
        setGeo({ ...geo, radiusKm: wider });
      },
    });
  }
  if (geo !== undefined) {
    exits.push({
      id: "anywhere",
      label: t(SEARCH_I18N_KEYS.emptyAnywhere),
      apply: () => {
        setGeo(null);
      },
    });
  }

  const parent = parentCategory(state.category);
  if (parent !== undefined) {
    exits.push({
      id: "up",
      label: t(SEARCH_I18N_KEYS.emptyUpALevel),
      apply: () => {
        setCategory(parent);
      },
    });
  }
  if (state.category !== undefined && canClearCategory) {
    exits.push({
      id: "catalogue",
      label: t(SEARCH_I18N_KEYS.categoryClear),
      apply: () => {
        setCategory(null);
      },
    });
  }

  const typed = state.q !== "";
  if (typed && canClearText) {
    exits.push({
      id: "query",
      label: t(SEARCH_I18N_KEYS.boxClear),
      // `patch` and not `setText`: this is a press, not a keystroke, so it
      // opens a history entry and Back brings the words back.
      apply: () => {
        patch({ q: "" });
      },
    });
  }
  // Spelling is the advice where only the words are left to blame.
  const checkQuery = typed && (exits.length === 0 || exits[0]?.id === "query");
  if (several) exits.push(...drops);

  const extra = props.renderExtra?.();
  if (exits.length === 0 && !typed && extra === undefined) return null;

  return (
    <Flex vertical gap={spacing[4]} data-testid="search-empty-exits" style={EXITS}>
      {(exits.length > 0 || typed) && (
        <Typography.Text type="secondary" style={CENTRED}>
          {t(
            checkQuery
              ? SEARCH_I18N_KEYS.emptyCheckQuery
              : SEARCH_I18N_KEYS.emptyExitsTitle
          )}
        </Typography.Text>
      )}
      {extra}
      {exits.length > 0 && (
        <Flex wrap justify="center" gap={spacing[2]}>
          {exits.map((exit, index) => (
            <Button
              key={exit.id}
              type={index === 0 ? "primary" : "default"}
              data-testid={`search-empty-exit-${exit.id}`}
              data-analytics="none"
              data-analytics-reason="widening a search is a read, not a flow step"
              style={{ ...EXIT_BUTTON, minBlockSize: token.controlHeight }}
              onClick={() => {
                onExit?.();
                exit.apply();
              }}
            >
              {exit.label}
            </Button>
          ))}
        </Flex>
      )}
    </Flex>
  );
}
