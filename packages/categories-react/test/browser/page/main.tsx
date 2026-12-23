/**
 * Every tile anatomy of both skin components, one `<section data-variant>` for
 * each kind of picture a host or the catalogue puts in a tile.
 *
 * `?surface=card|flat`, `?box=border` for a host with a `border-box` reset.
 * `@tiles` is the source under test, or a recorded ref's (`record-flat.mjs`).
 *
 * `data-ready` on the root element says `"true"` once the page can be measured,
 * and until then what it is waiting for.
 *
 * Flat boxes are compared with recorded numbers, so the flat page draws all
 * text in `ahem.ttf`: its metrics are the same on every OS. The card page keeps
 * the machine's fonts, its assertions hold in any.
 */
import type { ReactElement, ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider, createI18n } from "@stapel/core";
import "@stapel/tokens/tokens.css";
import {
  CategoriesProvider,
  categoryLabel,
  createCategoriesRuntime,
  registerCategoriesI18n,
} from "@tiles/index.js";
import type { Category } from "@tiles/index.js";
import { CategoryCarouselStrip, CategoryTileGrid } from "@tiles/default/index.js";
import type { CategoryTileGridProps } from "@tiles/default/index.js";
import { categoryRow } from "../../fixtures.js";

const query = new URLSearchParams(location.search);
const surface = query.get("surface") === "flat" ? "flat" : "card";
document.documentElement.setAttribute("data-theme", "light");
const style = document.createElement("style");
style.textContent =
  "body{margin:0;background:var(--stapel-surface);color:var(--stapel-text);font-family:system-ui,sans-serif}" +
  (query.get("box") === "border" ? "*,*::before,*::after{box-sizing:border-box}" : "") +
  // A host's own picture class: one class, which must beat the skin's rules.
  ".host-avatar{width:40px;height:40px;object-fit:cover;border-radius:20px}" +
  ".host-badge{position:absolute;top:-6px;right:-6px;width:12px;height:12px;background:red}" +
  (surface === "flat"
    ? "@font-face{font-family:Ahem;src:url(/ahem.ttf);font-display:block}" +
      "*,*::before,*::after{font-family:Ahem!important}"
    : "");
document.head.append(style);

// Short names fit on one line and the long one is clamped in any font, so no
// card height depends on which fonts the machine has.
const NAMES = ["Aa", "Bb", "Mmmm ".repeat(40).trim(), "Dd"];
const row = (name: string, i: number): Category =>
  categoryRow(i + 1, `c${String(i + 1)}`, name, null, "", "", {
    carousel_enabled: true,
    carousel_icon: "/art.svg",
    catalog_icon: "/art.svg",
  });
const rows = NAMES.map(row);
const entry = (category: Category, icon: string | null) => ({
  category,
  label: categoryLabel(category),
  icon,
  href: `/c/${category.slug}`,
});

const square = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200"><rect width="200" height="200" fill="#e8590c"/></svg>'
)}`;
const shape = <rect width="24" height="24" fill="#1864ab" />;

/** `undefined` draws the library's own picture. */
const KINDS: Record<string, ((src: string) => ReactNode) | undefined> = {
  library: undefined,
  monogram: undefined,
  natural: (src) => <img src={src} alt="" />,
  sized: () => <img src={square} alt="" width={64} height={64} />,
  classed: () => <img src={square} alt="" className="host-avatar" />,
  wrapped: (src) => (
    <span>
      <img src={src} alt="" />
    </span>
  ),
  picture: () => (
    <picture>
      <img src={square} alt="" width={40} height={40} />
    </picture>
  ),
  badge: () => (
    <span style={{ position: "relative", display: "inline-flex" }}>
      <img src={square} alt="" width={24} height={24} />
      <i className="host-badge" />
    </span>
  ),
  viewbox: () => <svg viewBox="0 0 24 24">{shape}</svg>,
  svg: () => (
    <svg viewBox="0 0 24 24" width="40" height="40">
      {shape}
    </svg>
  ),
  // Text is not held to the picture's box, so it is measured on flat only.
  // A letter, not an emoji: an emoji is drawn by the OS's own font.
  ...(surface === "flat" ? { glyph: () => <span style={{ fontSize: 28 }}>X</span> } : {}),
};

/** Enough rows for a three-digit "+N". */
const MANY = Array.from({ length: 122 }, (_, i) => row("Aa", i));

const SHAPES: ReadonlyArray<readonly [string, Partial<CategoryTileGridProps>]> = [
  ["regular", {}],
  ["dense", { density: "compact" }],
  ["compact", { size: "compact" }],
];

function Variant(props: { name: string; children: ReactNode }): ReactElement {
  return (
    <section data-variant={props.name} style={{ marginBlockEnd: 16 }}>
      <h6 style={{ margin: 0 }}>{props.name}</h6>
      {props.children}
    </section>
  );
}

function Page(): ReactElement {
  return (
    <>
      {SHAPES.map(([name, extra]) =>
        (["scroll", "wrap"] as const).map((layout) => (
          <div key={name + layout}>
            {Object.entries(KINDS).map(([kind, render]) => (
              <Variant key={kind} name={`grid ${surface} ${name} ${layout} ${kind}`}>
                <CategoryTileGrid
                  {...extra}
                  layout={layout}
                  tileSurface={surface}
                  entries={rows.map((c) => entry(c, kind === "monogram" ? null : "/art.svg"))}
                  {...(render !== undefined ? { renderIcon: render } : {})}
                />
              </Variant>
            ))}
            <Variant name={`grid ${surface} ${name} ${layout} many`}>
              <CategoryTileGrid
                {...extra}
                layout={layout}
                tileSurface={surface}
                entries={MANY.map((c) => entry(c, "/art.svg"))}
                allTile={false}
                maxVisible={2}
                overflow="modal"
              />
            </Variant>
          </div>
        ))
      )}
      <Variant name={`strip ${surface}`}>
        <CategoryCarouselStrip
          tileSurface={surface}
          renderIcon={(src) => <img src={src} alt="" width={36} height={24} />}
        />
      </Variant>
      {surface === "card" && (
        // The box held for a row that has not arrived: not a tile, and read
        // against the tiles that have.
        <div data-skeleton style={{ marginBlockEnd: 16 }}>
          <CategoryTileGrid size="compact" tileSurface="card" reserve="pending" reserveCount={4} />
        </div>
      )}
    </>
  );
}

const fetchRows = (async () =>
  new Response(JSON.stringify(rows), {
    headers: { "content-type": "application/json" },
  })) as typeof globalThis.fetch;
const i18n = createI18n({ locale: "en" });
registerCategoriesI18n(i18n);
const root = document.getElementById("root");
if (root === null) throw new Error("no #root");
createRoot(root).render(
  <QueryClientProvider client={new QueryClient()}>
    <I18nProvider i18n={i18n}>
      <CategoriesProvider
        runtime={createCategoriesRuntime({
          baseUrl: "https://categories.test/categories/api/v1/",
          fetch: fetchRows,
        })}
      >
        <Page />
      </CategoriesProvider>
    </I18nProvider>
  </QueryClientProvider>
);

/** Resolves once every variant, picture and font is in; `open` waits for it. */
async function settle(): Promise<void> {
  const state = document.documentElement.dataset;
  // Recorded numbers mean nothing in a substitute font.
  if (surface === "flat" && (await document.fonts.load("16px Ahem")).length === 0) {
    state["ready"] = "ahem.ttf did not load";
    return;
  }
  for (;;) {
    const sections = [...document.querySelectorAll("section[data-variant]")];
    const bare = sections.filter((s) => s.querySelector("a") === null).length;
    const pending = [...document.images].filter((img) => {
      img.loading = "eager";
      return !img.complete || img.naturalWidth === 0;
    }).length;
    if (sections.length > 0 && bare === 0 && pending === 0) break;
    state["ready"] =
      `${String(sections.length)} sections, ${String(bare)} without a link, ${String(pending)} images not drawn`;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  await document.fonts.ready;
  state["ready"] = "true";
}
document.documentElement.dataset["ready"] = "starting";
void settle();
