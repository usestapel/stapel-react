/**
 * A grid of listing cards that has not arrived yet.
 *
 * The skeleton IS the card with nothing written in it: the same size
 * container, the same antd `<Card>`, the same media well, and the same type
 * classes on the same elements. Its photo box and its line boxes follow the
 * card's at any width and with any host override, so the photographs land
 * where the placeholders stood.
 */
import { useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, ReactElement } from "react";
import { Card, Flex, Typography, theme as antdTheme } from "antd";
import { SkinTheme } from "@stapel/tokens-antd/skin";
import { spacing } from "@stapel/tokens";
import {
  CARD_BLEED_CLASS,
  CARD_BONE_CLASS,
  CARD_FILL,
  CARD_FRAME_CLASS,
  CARD_MAIN_CLASS,
  CARD_MEDIA_CLASS,
  CARD_PRICE_CLASS,
  CARD_QUERY_CLASS,
  CARD_SKELETON_CLASS,
  CARD_TARGET_STYLE_HREF,
  CARD_TEXT_STYLE,
  CARD_TILE_CLASS,
  CARD_TITLE_CLASS,
  cardChrome,
  cardTargetCss,
} from "./ListingCard.js";
import { LISTING_PHOTO_RATIO } from "./ListingPhoto.js";
import { LOCATION_CLAMP_CLASS } from "./titleClamp.js";
import type { ThemeModeProp } from "./types.js";

/** The narrowest a card may get before the grid drops a column. */
export const FAVORITES_CARD_MIN = "15rem";

/** The card grid of the board and of the favourites, loaded or loading. */
export const CARD_GRID_STYLE: CSSProperties = {
  display: "grid",
  gridTemplateColumns: `repeat(auto-fill, minmax(${FAVORITES_CARD_MIN}, 1fr))`,
  gap: spacing[4],
};

/** Fills a first screen at every column count this grid reaches, and is whole
 * rows at two, four and five across. */
const SKELETON_COUNT = 20;

/** The row assumed while the grid's own columns cannot be read. */
const UNKNOWN_COLUMNS = 4;

/** How many tracks a computed `grid-template-columns` holds, when it is one:
 * lengths in pixels, and not the `repeat()` it was written as. */
function trackCount(computed: string): number | undefined {
  const tracks = computed.trim().split(/\s+/);
  return tracks.every((track) => /^[\d.]+px$/.test(track)) ? tracks.length : undefined;
}

/** A line box needs a character to have a height. */
const BLANK = "\u00A0";

/** Price, title, place: the three lines a card nearly always has. */
const BONES = [
  { type: CARD_PRICE_CLASS, width: "55%", strong: true },
  { type: CARD_TITLE_CLASS, width: "90%", strong: false },
  { type: LOCATION_CLAMP_CLASS, width: "40%", strong: false },
] as const;

/** One card's placeholder. Hidden from the accessibility tree: the loading
 * region around it says what is happening, once. */
export function ListingCardSkeleton(props: ThemeModeProp): ReactElement {
  const { token } = antdTheme.useToken();
  return (
    <SkinTheme surface="bare" {...(props.mode !== undefined ? { mode: props.mode } : {})}>
      <style href={CARD_TARGET_STYLE_HREF} precedence="default">
        {cardTargetCss()}
      </style>
      <div className={CARD_QUERY_CLASS} aria-hidden="true" data-testid="listings-card-skeleton">
        <Card {...cardChrome(token)} className={`${CARD_TILE_CLASS} ${CARD_SKELETON_CLASS}`}>
          <div className={`${CARD_FRAME_CLASS} ${CARD_BLEED_CLASS}`}>
            <div
              className={CARD_MEDIA_CLASS}
              style={{ aspectRatio: LISTING_PHOTO_RATIO, background: CARD_FILL }}
            />
            <div className={CARD_MAIN_CLASS}>
              <Flex vertical gap={spacing[1]} style={CARD_TEXT_STYLE}>
                {BONES.map((bone) => (
                  <Typography.Text
                    key={bone.type}
                    strong={bone.strong}
                    className={`${bone.type} ${CARD_BONE_CLASS}`}
                    style={{ width: bone.width }}
                  >
                    {BLANK}
                  </Typography.Text>
                ))}
              </Flex>
            </div>
          </div>
        </Card>
      </div>
    </SkinTheme>
  );
}

export interface ListingGridSkeletonProps {
  /** What the region is announced as, once for the whole grid. */
  readonly label: string;
  /** How many cards are expected, when the surface knows it, or `"row"` for
   * one row of the grid's own columns. At most a screenful is drawn. */
  readonly count?: number | "row";
  readonly testId?: string;
}

/** The grid while its first page loads: one polite status, and cards' worth of
 * placeholders in the columns the cards will take. */
export function ListingGridSkeleton(props: ListingGridSkeletonProps): ReactElement {
  const grid = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(UNKNOWN_COLUMNS);
  const row = props.count === "row";
  // Before paint, so the assumed row is never seen where the real one differs.
  useLayoutEffect(() => {
    if (!row || grid.current === null) return;
    const found = trackCount(getComputedStyle(grid.current).gridTemplateColumns);
    if (found !== undefined) setColumns(found);
  }, [row]);
  const count = Math.min(
    props.count === "row" ? columns : (props.count ?? SKELETON_COUNT),
    SKELETON_COUNT
  );
  const slots = Array.from({ length: count }, (_, slot) => `slot-${String(slot)}`);
  return (
    <div
      ref={grid}
      role="status"
      aria-busy="true"
      aria-label={props.label}
      data-testid={props.testId ?? "listings-grid-loading"}
      data-stapel-load-state="loading"
      style={CARD_GRID_STYLE}
    >
      {slots.map((slot) => (
        <ListingCardSkeleton key={slot} />
      ))}
    </div>
  );
}
