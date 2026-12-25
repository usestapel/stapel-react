/** What `<ImagePager>` and `<ImageCarousel>` share: the common props, the
 * slides, the counter and the stylesheet. */
import type { CSSProperties, ReactElement, ReactNode } from "react";
import { fontSize, radii, spacing } from "@stapel/tokens-antd";
import { Image } from "../Image.js";
import type { ImageProps } from "../Image.js";
import type { StapelImage } from "../tiers.js";

export const IMAGE_GALLERY_CLASS = "stapel-image-gallery";
export const IMAGE_GALLERY_COUNTER_CLASS = "stapel-image-gallery-count";
export const IMAGE_GALLERY_STYLE_HREF = "stapel-image-gallery";

/** The shape of the box, unless a host names another. */
export const IMAGE_GALLERY_ASPECT = "4 / 3";

/** Which photograph, of how many. `number` counts from 1. */
export interface ImageGalleryPosition {
  readonly number: number;
  readonly total: number;
}

/** What `renderSlide` is told beside the ready picture. */
export interface ImageGallerySlide extends ImageGalleryPosition {
  readonly image: StapelImage;
  readonly alt: string;
}

export interface ImageGalleryProps {
  /** The pictures, in order. An empty list renders nothing. */
  readonly images: readonly StapelImage[];
  /** The alt text of one picture. The package owns no copy. */
  readonly alt: (position: ImageGalleryPosition) => string;
  /** The strip's accessible name ("Photos of this post"). */
  readonly label: string;
  /** The row of dots: an indicator, not a control. */
  readonly selector?: boolean;
  /** The pill in the trailing bottom corner. `true` writes "3 / 16"; a
   * function writes the host's own words. Default `false`. */
  readonly counter?: boolean | ((position: ImageGalleryPosition) => string);
  /** A CSS `aspect-ratio` for the box. Default {@link IMAGE_GALLERY_ASPECT}. */
  readonly aspectRatio?: string;
  /** How a picture fills its slide. Default `"cover"`. */
  readonly fit?: ImageProps["fit"];
  /** What a picture that will not load is drawn as; see `<Image>`. */
  readonly renderError?: ImageProps["renderError"];
  /** Draw a slide around the ready picture (a link, an overlay) or instead of
   * it. The returned element fills the slide. */
  readonly renderSlide?: (picture: ReactElement, slide: ImageGallerySlide) => ReactNode;
  /** The slide to show, 0-based. A CHANGE of this value moves the strip; the
   * person can move it on from there. */
  readonly index?: number;
  /** Called with the 0-based index when the photograph on screen changes. */
  readonly onIndexChange?: (index: number) => void;
  readonly className?: string;
  readonly style?: CSSProperties;
  /** On the box; the strip carries `<id>-strip`, the counter `<id>-counter`. */
  readonly "data-testid"?: string;
}

/** A property a host sets on `:root` or around a gallery. */
const GALLERY_DEFAULTS = { radius: `${String(radii.lg)}px` } as const;
function galleryVar(name: keyof typeof GALLERY_DEFAULTS): string {
  return `var(--stapel-image-gallery-${name},${GALLERY_DEFAULTS[name]})`;
}

const FILL: CSSProperties = { width: "100%", height: "100%" };

/** One element per picture, keyed by its url (and by its turn, for a picture
 * that is in the list twice). */
export function gallerySlides(props: ImageGalleryProps): ReactElement[] {
  const total = props.images.length;
  const seen = new Map<string, number>();
  return props.images.map((image, index) => {
    const turn = seen.get(image.url) ?? 0;
    seen.set(image.url, turn + 1);
    const number = index + 1;
    const alt = props.alt({ number, total });
    const picture = (
      <Image
        meta={image}
        alt={alt}
        fit={props.fit ?? "cover"}
        draggable={false}
        style={FILL}
        {...(props.renderError !== undefined ? { renderError: props.renderError } : {})}
      />
    );
    return (
      <Slide key={`${image.url}#${String(turn)}`}>
        {props.renderSlide?.(picture, { image, alt, number, total }) ?? picture}
      </Slide>
    );
  });
}

function Slide(props: { readonly children: ReactNode }): ReactElement {
  return <div className="stapel-image-gallery-slide">{props.children}</div>;
}

/** The "3 / 16" pill. It announces itself: a swipe is a move a screen reader
 * hears of nowhere else. */
export function GalleryCounter(props: {
  readonly counter: ImageGalleryProps["counter"];
  readonly active: number;
  readonly total: number;
  readonly testId: string | undefined;
}): ReactElement | null {
  const { counter, total } = props;
  if (counter === undefined || counter === false || total < 2) return null;
  const position = { number: props.active + 1, total };
  return (
    <span
      className={IMAGE_GALLERY_COUNTER_CLASS}
      aria-live="polite"
      {...(props.testId !== undefined ? { "data-testid": `${props.testId}-counter` } : {})}
    >
      {counter === true ? (
        // Left to right in any page: bidi reordering turns "1 / 4" into "4 / 1".
        <span dir="ltr">{`${String(position.number)} / ${String(total)}`}</span>
      ) : (
        counter(position)
      )}
    </span>
  );
}

/** The rules an inline style cannot say, one copy per page. */
export function imageGalleryCss(): string {
  const box = `.${IMAGE_GALLERY_CLASS}`;
  const strip = `${box} [data-stapel-carousel-strip]`;
  // Doubled, so a host's single class on a `span` does not tie with it.
  const counter = `.${IMAGE_GALLERY_COUNTER_CLASS}.${IMAGE_GALLERY_COUNTER_CLASS}`;
  return [
    // The counter's containing block; its layer stays inside the gallery.
    `${box}{position:relative;isolation:isolate}`,
    `.stapel-image-gallery-slide>*{display:block;inline-size:100%;block-size:100%}`,
    // `pointer-events:none`: the box owns the gestures, and a pill that
    // swallowed a pointer would make one corner of it dead to them.
    `${counter}{position:absolute;inset-block-end:${String(spacing[2])}px;` +
      `inset-inline-end:${String(spacing[2])}px;z-index:1;pointer-events:none;` +
      `padding:${String(spacing[1] / 2)}px ${String(spacing[2])}px;` +
      `border-radius:${String(radii.full)}px;` +
      // stapel-color-literal: the pill sits ON a photograph, which is neither light nor dark, so a scrim and white text are right in both themes.
      `background:rgba(0,0,0,0.55);color:#fff;` +
      `font-size:${String(fontSize.xs.fontSize)}px;` +
      `line-height:${String(fontSize.xs.lineHeight)}px;` +
      `font-variant-numeric:tabular-nums}`,
    // Both pans and the pinch are the browser's.
    `${strip}{touch-action:manipulation}`,
    // Under a finger the pager hands a sideways pan it cannot use to the
    // scroller around it; a trackpad keeps the strip's own containment, so
    // running off the end is no history swipe.
    `${box}[data-gallery="pager"][data-gallery-photos="1"] [data-stapel-carousel-strip]{overscroll-behavior-x:auto}`,
    `@media (pointer: coarse){${box}[data-gallery="pager"] [data-stapel-carousel-strip]{overscroll-behavior-x:auto}}`,
    // A cursor sweep must not queue easing curves.
    `${box}[data-scrubbing="true"] [data-stapel-carousel-strip]{scroll-behavior:auto}`,
  ].join("\n");
}

/** `class`, `style` and the test id of a gallery's box. */
export function boxProps(props: ImageGalleryProps): {
  className: string;
  style?: CSSProperties;
  "data-testid"?: string;
} {
  const id = props["data-testid"];
  return {
    className:
      props.className !== undefined
        ? `${IMAGE_GALLERY_CLASS} ${props.className}`
        : IMAGE_GALLERY_CLASS,
    ...(props.style !== undefined ? { style: props.style } : {}),
    ...(id !== undefined ? { "data-testid": id } : {}),
  };
}

/** The strip's own test id, and the corner of its slides. */
export function stripProps(props: ImageGalleryProps): {
  style: CSSProperties;
  "data-testid"?: string;
} {
  const id = props["data-testid"];
  return {
    style: { ["--skin-carousel-radius" as string]: galleryVar("radius") },
    ...(id !== undefined ? { "data-testid": `${id}-strip` } : {}),
  };
}
