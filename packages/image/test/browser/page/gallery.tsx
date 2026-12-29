/**
 * One gallery, 340px wide, over four linked pictures.
 * `?c=pager` draws the pager, otherwise the carousel; `rtl`, `one` and `index`
 * set the direction, a single picture and the first `index`.
 */
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { SkinTheme } from "@stapel/tokens-antd/skin";
import { ImageCarousel, ImagePager } from "@image/default/gallery.js";
import * as velocity from "@image/gallery/velocity.js";
import type { StapelImage } from "@image/index.js";

declare global {
  interface Window {
    /** Every index `onIndexChange` reported, in order. */
    __seen: number[];
    /** Hands the gallery a new `index`. */
    __setIndex: (index: number) => void;
    /** The library's own reading of a pointer's speed. */
    __velocity: typeof velocity;
  }
}

const query = new URLSearchParams(location.search);
const picture = (name: string): StapelImage => ({
  source: "link",
  url: `https://cdn.example/image/${name}`,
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
});
const images = ["a", "b", "c", "d"].map(picture);
window.__seen = [];
window.__velocity = velocity;

function Gallery() {
  const [index, setIndex] = useState(query.has("index") ? Number(query.get("index")) : undefined);
  window.__setIndex = setIndex;
  const Component = query.get("c") === "pager" ? ImagePager : ImageCarousel;
  return (
    <Component
      images={query.has("one") ? images.slice(0, 1) : images}
      alt={(position) => `Photo ${String(position.number)}`}
      label="Photos"
      data-testid="g"
      counter
      onIndexChange={(next) => window.__seen.push(next)}
      {...(index === undefined ? {} : { index })}
      renderSlide={(ready, slide) => <a href={`#opened${String(slide.number)}`}>{ready}</a>}
    />
  );
}

createRoot(document.getElementById("root") as HTMLElement).render(
  <SkinTheme surface="base">
    <div dir={query.has("rtl") ? "rtl" : "ltr"} style={{ width: 340 }}>
      <Gallery />
    </div>
  </SkinTheme>
);
