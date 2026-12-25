/**
 * Several pictures in one box: the pager a card uses and the carousel a post
 * or a detail page uses, over the same four numbered plates.
 *
 * The plates are `data:` pictures for the reason `Image.demo.tsx` gives, and
 * carry their own number: what a reviewer has to see is WHICH picture is on
 * screen and how much of the next one shows.
 */
import type { CSSProperties, ReactElement } from "react";
import { defineDemo } from "@stapel/showcase";
import { SkinTheme } from "@stapel/tokens-antd/skin";
import { ImageCarousel, ImagePager } from "../src/default/gallery.js";
import type { StapelImage } from "../src/tiers.js";

// Developer-facing: the package owns no copy, so the showcase supplies it.
const COPY = { label: "Demo photographs", alt: "Demo photograph" } as const;

const SHADES = ["#c9d6df", "#f0d9b5", "#cfe3c8", "#e3cfe0"] as const;

function plate(shade: string, index: number): StapelImage {
  const doc =
    `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600">` +
    `<rect width="800" height="600" fill="${shade}"/>` +
    `<text x="50%" y="50%" text-anchor="middle" dominant-baseline="middle" ` +
    `font-family="ui-sans-serif,system-ui,sans-serif" font-size="200" fill="#3a3a46">` +
    `${String(index + 1)}</text></svg>`;
  return {
    source: "link",
    url: `data:image/svg+xml,${encodeURIComponent(doc)}`,
    mime: "image/svg+xml",
    width: 800,
    height: 600,
    aspect: 4 / 3,
    square: false,
    preview_b64: null,
    variants: [],
    kind: "image",
    preview_kind: "blur",
    duration_ms: null,
    poster_url: null,
    meta_status: "ok",
    meta_reason: null,
  };
}

const PHOTOS = SHADES.map(plate);
const alt = (position: { number: number }): string => `${COPY.alt} ${String(position.number)}`;

const card: CSSProperties = { maxWidth: 280 };
const post: CSSProperties = { maxWidth: 390 };

function Frame(props: { style: CSSProperties; children: ReactElement }): ReactElement {
  return (
    <SkinTheme surface="base" style={{ padding: 16 }}>
      <div style={props.style}>{props.children}</div>
    </SkinTheme>
  );
}

export default defineDemo({
  id: "image.gallery",
  title: "Pager and carousel",
  description:
    "Several pictures in one box. The pager shows one at a time: a mouse turns them by crossing the box, a finger swipes. The carousel leaves the edge of the next picture showing: a finger scrolls it, a mouse drag turns one picture and settles. Dots and counter are optional in both.",
  component: ImagePager,
  tokens: ["surface", "surface-raised", "border", "text-muted"],
  variants: {
    pager: {
      description: "A card's photographs: dots by default, one zone of the box per picture.",
      viewport: "desktop",
      step: "pager",
      render: () => (
        <Frame style={card}>
          <ImagePager images={PHOTOS} alt={alt} label={COPY.label} />
        </Frame>
      ),
    },
    "pager-counter": {
      description: "The counter in place of the dots, for a set too long to count by eye.",
      viewport: "phone",
      step: "pager-counter",
      render: () => (
        <Frame style={card}>
          <ImagePager images={PHOTOS} alt={alt} label={COPY.label} selector={false} counter />
        </Frame>
      ),
    },
    carousel: {
      description: "A post's photographs: 14% of the strip belongs to the next one.",
      viewport: "phone",
      step: "carousel",
      render: () => (
        <Frame style={post}>
          <ImageCarousel images={PHOTOS} alt={alt} label={COPY.label} counter />
        </Frame>
      ),
    },
    single: {
      description: "One photograph takes the whole strip: no neighbour, no counter, no gesture.",
      viewport: "phone",
      step: "single",
      render: () => (
        <Frame style={post}>
          <ImageCarousel images={PHOTOS.slice(0, 1)} alt={alt} label={COPY.label} counter />
        </Frame>
      ),
    },
  },
});
