/**
 * `@stapel/image/gallery` — several pictures in one box: `<ImagePager>` (a
 * card's photographs) and `<ImageCarousel>` (a strip with the neighbour
 * showing), plus everything of `@stapel/image/gallery/core`.
 */
export * from "../gallery/index.js";
export { ImagePager } from "./ImagePager.js";
export type { ImagePagerProps } from "./ImagePager.js";
export { IMAGE_CAROUSEL_PEEK, ImageCarousel } from "./ImageCarousel.js";
export type { ImageCarouselProps } from "./ImageCarousel.js";
export { IMAGE_GALLERY_ASPECT } from "./galleryParts.js";
export type { ImageGalleryPosition, ImageGalleryProps, ImageGallerySlide } from "./galleryParts.js";
