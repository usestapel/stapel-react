/**
 * The gesture rules of the image pager and the image carousel: numbers and
 * pure functions, plus the few DOM reads they are fed from. No React, no
 * component library. A port to another platform copies this file.
 */

/**
 * The environment a hover scrub is allowed in. Two gates, and both are needed:
 * this query says the DEVICE has a real pointer, `pointerType === "mouse"`
 * says THIS event came from it. A touch laptop answers the query and still
 * delivers finger events.
 */
export const SCRUB_MEDIA = "(hover: hover) and (pointer: fine)";

/**
 * How far a drag travels before it is a gesture at all, in CSS pixels. Under
 * this it is a tap that wobbled. The floor, not the price: a photograph costs
 * {@link SWIPE_COMMIT_FRACTION} of a slide or a flick.
 */
export const SWIPE_MIN_PX = 32;

/**
 * How much of ONE slide's own measured width a slow drag must cover to turn
 * the photograph. A fraction and not a pixel count, because the same distance
 * is a third of a card in a desktop grid and a twelfth of one on a phone.
 */
export const SWIPE_COMMIT_FRACTION = 0.3;

/**
 * The speed, in CSS pixels per millisecond, at which a SHORT drag turns the
 * photograph. A careful drag runs at 0.1–0.3, a flick at 0.8–2; 0.5 sits in
 * the empty band between them.
 */
export const SWIPE_FLICK_VELOCITY = 0.5;

/**
 * The window the pager measures the speed over, in milliseconds. A flick is
 * what the pointer was doing as it left, not the average of the gesture: a
 * drag that crawls for a second and is then thrown counts as thrown.
 */
export const SWIPE_VELOCITY_WINDOW_MS = 100;

/**
 * How much more horizontal than vertical a drag must be. Above 1, because a
 * thumb scrolling a page travels a few degrees off vertical.
 */
export const SWIPE_AXIS_RATIO = 1.2;

/**
 * How far a pressed mouse moves sideways before the carousel's strip follows
 * it, in CSS pixels. Under this the press is a click and a slide's link opens.
 */
export const DRAG_SLOP_PX = 5;

/**
 * Which of `count` equal zones the pointer is over, counted from the left.
 *
 * Clamped at both ends: `offsetX` can be reported one pixel past the box's own
 * width, and an index of `count` is a photograph that does not exist.
 */
export function segmentIndex(offsetX: number, width: number, count: number): number {
  if (count <= 1 || width <= 0) return 0;
  const raw = Math.floor((offsetX / width) * count);
  return Math.min(count - 1, Math.max(0, raw));
}

/**
 * A drag → the number of photographs it asks for: `1` for a drag to the left,
 * `-1` for one to the right, `0` for a drag that has not earned one. One
 * gesture is worth at most one photograph, however far it travelled.
 *
 * @param dx         Horizontal travel from the press, signed, in CSS pixels.
 * @param dy         Vertical travel from the press, signed.
 * @param slideWidth The measured width of ONE slide. `0` means it could not
 *   be measured; the decision then falls back to {@link SWIPE_MIN_PX} alone.
 * @param velocity   The pointer's speed in CSS pixels per millisecond.
 */
export function swipeStep(
  dx: number,
  dy: number,
  slideWidth = 0,
  velocity = 0
): -1 | 0 | 1 {
  const across = Math.abs(dx);
  if (across < SWIPE_MIN_PX) return 0;
  if (across <= Math.abs(dy) * SWIPE_AXIS_RATIO) return 0;
  const far = slideWidth > 0 ? across >= slideWidth * SWIPE_COMMIT_FRACTION : true;
  if (!far && velocity < SWIPE_FLICK_VELOCITY) return 0;
  return dx < 0 ? 1 : -1;
}

/**
 * Where a released carousel strip settles.
 *
 * A flick, {@link SWIPE_MIN_PX} of travel leaving at {@link SWIPE_FLICK_VELOCITY}
 * or faster, goes to the next resting place in its own direction, and at least
 * one photograph on from `from` when the whole drag went that way: a second
 * flick, made while the first one settles, is worth a photograph too. Any other
 * release goes to the nearest one.
 *
 * @param rests    The scroll offset each slide rests at, ascending.
 * @param offset   The strip's offset at the release, on the same axis.
 * @param velocity The strip's speed at the release in CSS pixels per
 *   millisecond, positive towards the later slides.
 * @param travel   The strip's way since the press, positive towards the later
 *   slides.
 * @param from     The photograph the drag began on.
 */
export function settleIndex(
  rests: readonly number[],
  offset: number,
  velocity: number,
  travel: number,
  from = 0
): number {
  let nearest = 0;
  rests.forEach((rest, i) => {
    if (Math.abs(rest - offset) < Math.abs((rests[nearest] ?? 0) - offset)) nearest = i;
  });
  if (Math.abs(travel) < SWIPE_MIN_PX || Math.abs(velocity) < SWIPE_FLICK_VELOCITY) {
    return nearest;
  }
  const last = Math.max(0, rests.length - 1);
  const onward = travel * velocity > 0;
  // One pixel of play: an offset is rounded to the device's own pixels.
  if (velocity > 0) {
    const next = rests.findIndex((rest) => rest > offset + 1);
    const found = next < 0 ? nearest : next;
    return onward ? Math.min(last, Math.max(found, from + 1)) : found;
  }
  const before = rests.filter((rest) => rest < offset - 1).length;
  const found = before === 0 ? nearest : before - 1;
  return onward ? Math.max(0, Math.min(found, from - 1)) : found;
}

/**
 * The index of the child whose left edge is nearest the box's.
 *
 * Rectangles rather than `scrollLeft / slideWidth`: the arithmetic version has
 * to know the gap, the peek and the writing direction.
 */
export function nearestPhotoIndex(box: HTMLElement): number {
  const origin = box.getBoundingClientRect().left;
  let best = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let i = 0; i < box.children.length; i += 1) {
    const child = box.children.item(i);
    if (child === null) continue;
    const distance = Math.abs(child.getBoundingClientRect().left - origin);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  }
  return best;
}

/** The scrolling strip inside a gallery's box: `<SkinCarousel>`'s own. */
export function stripOf(box: HTMLElement): HTMLElement | null {
  return box.querySelector<HTMLElement>("[data-stapel-carousel-strip]");
}

/**
 * The width of ONE slide inside the gallery's strip, in CSS pixels. Read off
 * the slide: the box is wider than it by the peek, and the viewport says
 * nothing about a card in a grid. `0` when nothing can be measured.
 */
export function measureSlideWidth(box: HTMLElement): number {
  const slide = stripOf(box)?.children.item(0) ?? null;
  const width = slide === null ? 0 : slide.getBoundingClientRect().width;
  return width > 0 ? width : 0;
}

/** Scroll the strip inside `box` so that slide `index` is at its leading edge
 * (the right one in a right-to-left strip). */
export function showSlide(
  box: HTMLElement,
  index: number,
  behavior: ScrollBehavior,
  rtl = false
): void {
  const strip = stripOf(box);
  const slide = strip?.children.item(index) ?? null;
  if (strip === null || slide === null) return;
  const edge = rtl ? "right" : "left";
  const left =
    slide.getBoundingClientRect()[edge] -
    strip.getBoundingClientRect()[edge] +
    strip.scrollLeft;
  if (typeof strip.scrollTo === "function") {
    strip.scrollTo({ left, behavior });
  } else {
    strip.scrollLeft = left;
  }
}

/** Is this element laid out right to left? */
export function isRtl(node: Element): boolean {
  return getComputedStyle(node).direction === "rtl";
}

/** Does the person ask for less motion? */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Does this environment have a real pointer? `false` where there is no
 * `matchMedia` to ask, which is the safe side: a scrub that does not happen
 * costs a hover. */
export function hasFinePointer(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  try {
    return window.matchMedia(SCRUB_MEDIA).matches;
  } catch {
    return false;
  }
}
