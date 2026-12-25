/**
 * `@stapel/image/gallery/core` — the pager's and the carousel's behaviour
 * without a component library: the gesture rules and the hooks a host with its
 * own markup builds on.
 */
export {
  DRAG_SLOP_PX,
  SCRUB_MEDIA,
  SWIPE_AXIS_RATIO,
  SWIPE_COMMIT_FRACTION,
  SWIPE_FLICK_VELOCITY,
  SWIPE_MIN_PX,
  SWIPE_VELOCITY_WINDOW_MS,
  hasFinePointer,
  measureSlideWidth,
  nearestPhotoIndex,
  segmentIndex,
  settleIndex,
  swipeStep,
} from "./rules.js";
export { useFinePointer } from "./useFinePointer.js";
export { useImagePager } from "./useImagePager.js";
export type { ImagePagerBag, ImagePagerOptions } from "./useImagePager.js";
export { useStripPosition } from "./useStripPosition.js";
export type { StripPosition } from "./useStripPosition.js";
export { useDragStep } from "./useDragStep.js";
export type { DragStep } from "./useDragStep.js";
export { useImageCarousel } from "./useImageCarousel.js";
export type { ImageCarouselBag, ImageCarouselGesture, ImageCarouselOptions } from "./useImageCarousel.js";
