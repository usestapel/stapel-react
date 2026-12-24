/** A five-level trail of long names, with content under it. */
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider, createI18n } from "@stapel/core";
import "@stapel/tokens/tokens.css";
import {
  CategoriesProvider,
  createCategoriesRuntime,
  registerCategoriesI18n,
} from "@tiles/index.js";
import { CategoryBreadcrumbsBar } from "@tiles/default/index.js";
import { categoryRow } from "../../fixtures.js";

const rows = [1, 2, 3, 4, 5].map((id) =>
  categoryRow(
    id,
    `c${String(id)}`,
    `A rather long category name ${String(id)}`,
    id === 1 ? null : id - 1,
    Array.from({ length: id - 1 }, (_, i) => i + 1).join(","),
    id < 5 ? `${String(id + 1)},${String(id + 10)}` : "",
    { translatable: false }
  )
);
/** `?hold` never answers, so the page stays on the loading arm. */
const hold = new URLSearchParams(location.search).has("hold");
const fetchImpl = ((input: RequestInfo | URL) => {
  if (hold) return new Promise<Response>(() => undefined);
  const one = /\/categories\/(\d+)\/$/.exec(
    new URL(String(input instanceof Request ? input.url : input)).pathname
  );
  return Promise.resolve(
    new Response(JSON.stringify(rows[Number(one?.[1]) - 1] ?? {}), {
      headers: { "content-type": "application/json" },
    })
  );
}) as typeof fetch;

const runtime = createCategoriesRuntime({
  baseUrl: "https://categories.test/categories/api/v1/",
  fetch: fetchImpl,
});
const i18n = createI18n({ locale: "en" });
registerCategoriesI18n(i18n);

document.body.style.margin = "0";
createRoot(document.getElementById("root") as HTMLElement).render(
  <QueryClientProvider client={new QueryClient()}>
    <I18nProvider i18n={i18n}>
      <CategoriesProvider runtime={runtime}>
        <CategoryBreadcrumbsBar categoryId={5} />
        <div id="below" style={{ height: 2000 }}>
          Content
        </div>
      </CategoriesProvider>
    </I18nProvider>
  </QueryClientProvider>
);
