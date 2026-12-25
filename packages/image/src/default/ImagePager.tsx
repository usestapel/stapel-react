import type { ReactElement } from "react";
import { SkinCarousel } from "@stapel/tokens-antd/skin";
import { useImagePager } from "../gallery/useImagePager.js";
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

export interface ImagePagerProps extends ImageGalleryProps {
  /** The row of dots. Default `true`. */
  readonly selector?: boolean;
  /** Change the photograph as a mouse crosses the box, and go back to the
   * first when it leaves. Default `true`. */
  readonly hoverScrub?: boolean;
}

/**
 * A card's photographs: one fills the box. A mouse turns them by crossing it,
 * a finger by swiping, a keyboard by scrolling the focused strip.
 *
 * ```tsx
 * <ImagePager images={post.photos} alt={({ number }) => t(KEYS.photo, { number })}
 *   label={t(KEYS.photos)} counter />
 * ```
 */
export function ImagePager(props: ImagePagerProps): ReactElement | null {
  const total = props.images.length;
  const pager = useImagePager(total, {
    hoverScrub: props.hoverScrub ?? true,
    index: props.index,
    onIndexChange: props.onIndexChange,
    settledMoves: true,
  });
  if (total === 0) return null;
  return (
    <div
      ref={pager.ref}
      {...boxProps(props)}
      data-gallery="pager"
      data-gallery-photos={String(total)}
      data-gallery-active={String(pager.active)}
      data-scrubbing={String(pager.scrubbing)}
      data-analytics="none"
      data-analytics-reason="a look, not an outcome: the host reports through onIndexChange"
      onPointerMove={pager.onPointerMove}
      onPointerDown={pager.onPointerDown}
      onPointerUp={pager.onPointerUp}
      onPointerCancel={pager.onPointerCancel}
      onPointerLeave={pager.onPointerLeave}
    >
      <style href={IMAGE_GALLERY_STYLE_HREF} precedence="default">
        {imageGalleryCss()}
      </style>
      <SkinCarousel
        label={props.label}
        aspectRatio={props.aspectRatio ?? IMAGE_GALLERY_ASPECT}
        peek={false}
        dots={(props.selector ?? true) && total > 1}
        onSlideChange={pager.onSlideChange}
        {...stripProps(props)}
      >
        {gallerySlides(props)}
      </SkinCarousel>
      <GalleryCounter
        counter={props.counter}
        active={pager.active}
        total={total}
        testId={props["data-testid"]}
      />
    </div>
  );
}
