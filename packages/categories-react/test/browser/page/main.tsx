/**
 * Every tile anatomy of both skin components, one `<section data-variant>`
 * each. The picture is opaque to its own edges, so wherever its box touches a
 * backing the eye sees it too.
 *
 * `?theme=light|dark`, and `?box=border` for a host with a `border-box` reset.
 */
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider, createI18n } from "@stapel/core";
import "@stapel/tokens/tokens.css";
import {
  CategoriesProvider,
  categoryLabel,
  createCategoriesRuntime,
  registerCategoriesI18n,
} from "../../../src/index.js";
import type { Category } from "../../../src/index.js";
import {
  CategoryCarouselStrip,
  CategoryTileGrid,
} from "../../../src/default/index.js";
import type { CategoryTileGridProps } from "../../../src/default/index.js";
import { categoryRow } from "../../fixtures.js";

const query = new URLSearchParams(location.search);
document.documentElement.setAttribute("data-theme", query.get("theme") ?? "light");
const style = document.createElement("style");
style.textContent =
  "body{margin:0;background:var(--stapel-surface);color:var(--stapel-text);font-family:system-ui,sans-serif}" +
  (query.get("box") === "border" ? "*,*::before,*::after{box-sizing:border-box}" : "");
document.head.append(style);

const NAMES = [
  "Electronics",
  "Transportation",
  "Home appliances and furniture",
  "Services",
];
const rows: readonly Category[] = NAMES.map((name, i) =>
  categoryRow(i + 1, `c${String(i + 1)}`, name, null, "", "", {
    carousel_enabled: true,
    carousel_icon: "/art.svg",
    catalog_icon: "/art.svg",
  })
);
const entries = (icon: string | null) =>
  rows.map((category) => ({
    category,
    label: categoryLabel(category),
    icon,
    href: `/c/${category.slug}`,
  }));

const fetchRows = (async () =>
  new Response(JSON.stringify(rows), {
    headers: { "content-type": "application/json" },
  })) as typeof globalThis.fetch;

const SHAPES: ReadonlyArray<readonly [string, Partial<CategoryTileGridProps>]> = [
  ["regular", {}],
  ["dense", { density: "compact" }],
  ["compact", { size: "compact" }],
];

function Variant(props: { name: string; children: React.ReactNode }) {
  return (
    <section data-variant={props.name} style={{ marginBlockEnd: 16 }}>
      <h6 style={{ margin: 0 }}>{props.name}</h6>
      {props.children}
    </section>
  );
}

function Page() {
  return (
    <>
      {(["card", "flat"] as const).map((surface) => (
        <div key={surface}>
          {SHAPES.map(([shape, extra]) =>
            (["scroll", "wrap"] as const).map((layout) =>
              (["image", "monogram"] as const).map((art) => (
                <Variant key={shape + layout + art} name={`grid ${surface} ${shape} ${layout} ${art}`}>
                  <CategoryTileGrid
                    {...extra}
                    layout={layout}
                    tileSurface={surface}
                    entries={entries(art === "image" ? "/art.svg" : null)}
                  />
                </Variant>
              ))
            )
          )}
          {SHAPES.map(([shape, extra]) => (
            <Variant key={shape} name={`grid ${surface} ${shape} wrap overflow`}>
              <CategoryTileGrid
                {...extra}
                layout="wrap"
                tileSurface={surface}
                entries={entries("/art.svg")}
                maxVisible={1}
                overflow="modal"
              />
            </Variant>
          ))}
          {SHAPES.map(([shape, extra]) =>
            (["scroll", "wrap"] as const).map((layout) => (
              /* A host picture with no size of its own on the element. */
              <Variant key={"host" + shape + layout} name={`grid ${surface} ${shape} ${layout} host-picture`}>
                <CategoryTileGrid
                  {...extra}
                  layout={layout}
                  tileSurface={surface}
                  entries={entries("/art.svg")}
                  renderIcon={(src) => <img src={src} alt="" />}
                />
              </Variant>
            ))
          )}
          <Variant name={`strip ${surface}`}>
            <CategoryCarouselStrip
              tileSurface={surface}
              renderIcon={(src) => <img src={src} alt="" width={36} height={24} />}
            />
          </Variant>
        </div>
      ))}
    </>
  );
}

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
