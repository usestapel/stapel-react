/**
 * A result that has not arrived yet: the generic card's frame, photo ratio and
 * type steps with nothing written in them.
 *
 * In a grid that is the shape of the generic card. In a list it is a compact
 * row, a photo beside three lines, while the generic `<SearchResultCard>`
 * stacks a full-width photo: on a wide screen the placeholder is much shorter
 * than the card that replaces it.
 *
 * A host whose `renderCard` draws a different card passes its own placeholder
 * through `<SearchResultsPane renderCardSkeleton>`.
 */
import type { CSSProperties, ReactElement } from "react";
import { Card, Flex, Typography } from "antd";
import { cssVar, fontSize, radii, spacing } from "@stapel/tokens";
import { CARD_PHOTO_ASPECT } from "./SearchResultCard.js";
import type { SearchResultsLayout } from "./ViewSwitch.js";

const PULSE = "stapel-search-skeleton";
const BONE = `${PULSE}-bone`;
const PHOTO_CLASS = `${PULSE}-photo`;

/** The most placeholders ever drawn: more than a first screen at any column
 * count, and whole rows at one, two, four and five across. */
export const RESULTS_SKELETON_MAX = 20;

/** The placeholder's rules. A bar is clipped out of a full line box, so it
 * takes the line's height without looking like a solid block of text. */
export function resultSkeletonCss(): string {
  return (
    `.${BONE}{background:${cssVar("surface-sunken")};clip-path:inset(15% 0 round ${String(radii.sm)}px)}` +
    `@keyframes ${PULSE}{to{opacity:.6}}` +
    `@media (prefers-reduced-motion:no-preference){.${PULSE}{animation:${PULSE} 1s ease-in-out infinite alternate}}` +
    // Forced colours drop the fills, which leaves nothing to see. The bars are
    // unclipped there, or the clip takes the top and bottom edges off.
    `@media (forced-colors:active){.${BONE},.${PHOTO_CLASS}{border:1px solid CanvasText;clip-path:none}}`
  );
}

/** Title, price, place: a share of a card, and no longer than that in a row. */
const BONES = [
  { width: "min(90%, 400px)" },
  { width: "min(50%, 220px)", fontSize: fontSize.lg.fontSize },
  { width: "min(40%, 170px)" },
] as const;

/** A line box needs a character to have a height. */
const BLANK = "\u00A0";

const PHOTO: CSSProperties = {
  aspectRatio: CARD_PHOTO_ASPECT,
  borderRadius: radii.md,
  background: cssVar("surface-sunken"),
};

/** In a list the photo stands beside the text, and wraps above it where the
 * two do not fit on one line. */
const ROW_PHOTO: CSSProperties = { ...PHOTO, flex: "1 1 180px" };
const ROW_TEXT: CSSProperties = { flex: "999 1 260px" };

export function ResultCardSkeleton(props: {
  readonly layout: SearchResultsLayout;
}): ReactElement {
  const row = props.layout === "list";
  return (
    <Card
      size="small"
      data-testid="search-card-skeleton"
      styles={{ body: { padding: spacing[3] } }}
    >
      <style href={PULSE} precedence="default">
        {resultSkeletonCss()}
      </style>
      <Flex className={PULSE} vertical={!row} wrap={row} gap={spacing[2]}>
        <div className={PHOTO_CLASS} style={row ? ROW_PHOTO : PHOTO} />
        <Flex vertical gap={spacing[1]} style={row ? ROW_TEXT : undefined}>
          {BONES.map((bone) => (
            <Typography.Text key={bone.width} className={BONE} style={bone}>
              {BLANK}
            </Typography.Text>
          ))}
        </Flex>
      </Flex>
    </Card>
  );
}
