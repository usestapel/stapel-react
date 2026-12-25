import type { ReactElement } from "react";
import { SkinCarousel } from "@stapel/tokens-antd/skin";
import { useImageCarousel } from "../gallery/useImageCarousel.js";
import {
  GalleryCounter,
  IMAGE_GALLERY_ASPECT,
  IMAGE_GALLERY_STYLE_HREF,
  boxProps,
  gallerySlides,
  imageGalleryCss,
  stripProps,
} from "./galleryParts.js";
import type { ImageGalleryProps } from "./galleryParts.js";

/** How much of the strip the neighbouring photograph shows. */
export const IMAGE_CAROUSEL_PEEK = "14%";

export interface ImageCarouselProps extends ImageGalleryProps {
  /** The row of dots. Default `false`: the neighbour says there is more. */
  readonly selector?: boolean;
  /** The part of the strip left to the neighbour, as a CSS length or
   * percentage; `false` for none. Default {@link IMAGE_CAROUSEL_PEEK}. One
   * photograph always takes the whole strip. */
  readonly peek?: string | false;
  /** Drag the strip with a mouse. Default `true`. */
  readonly mouseDrag?: boolean;
}

/**
 * A strip of photographs with the edge of the next one showing. The browser
 * scrolls it under a finger and settles it on a photograph; a pressed mouse drags
 * it one to one, and it settles the same way at the release.
 *
 * ```tsx
 * <ImageCarousel images={post.photos} alt={({ number }) => t(KEYS.photo, { number })}
 *   label={t(KEYS.photos)} counter />
 * ```
 */
export function ImageCarousel(props: ImageCarouselProps): ReactElement | null {
  const total = props.images.length;
  const carousel = useImageCarousel(total, {
    mouseDrag: props.mouseDrag ?? true,
    index: props.index,
    onIndexChange: props.onIndexChange,
  });
  if (total === 0) return null;
  return (
    <div
      ref={carousel.ref}
      {...boxProps(props)}
      data-gallery="carousel"
      data-gallery-photos={String(total)}
      data-gallery-active={String(carousel.active)}
      data-analytics="none"
      data-analytics-reason="a look, not an outcome: the host reports through onIndexChange"
      {...carousel.gesture}
    >
      <style href={IMAGE_GALLERY_STYLE_HREF} precedence="default">
        {imageGalleryCss()}
      </style>
      <SkinCarousel
        label={props.label}
        aspectRatio={props.aspectRatio ?? IMAGE_GALLERY_ASPECT}
        peek={total > 1 ? (props.peek ?? IMAGE_CAROUSEL_PEEK) : false}
        dots={(props.selector ?? false) && total > 1}
        onSlideChange={carousel.onSlideChange}
        {...stripProps(props)}
      >
        {gallerySlides(props)}
      </SkinCarousel>
      <GalleryCounter
        counter={props.counter}
        active={carousel.active}
        total={total}
        testId={props["data-testid"]}
      />
    </div>
  );
}
