/**
 * The first frame wears the host's own brand (`src/siteColdStart.ts`).
 *
 * One build serves several brands, so the brand is known before `site/`
 * answers only from what the browser already holds: the remembered answer,
 * the brand the server stamped into the HTML, the hostname. Every value
 * `data-brand` takes is recorded, because a wrong brand held for one frame is
 * enough to start a colour transition from it.
 */
import { StrictMode } from "react";
import type { ReactElement } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { createStapelClient } from "../src/client.js";
import { useHostBrand } from "../src/dom.js";
import { SiteProvider, useSite } from "../src/site.js";
import type { Site } from "../src/site.js";

const root = document.documentElement;

function site(key: string, host: string): Site {
  return {
    host,
    matched: true,
    primary: key === "southgate",
    locale: "en",
    brand: {
      key,
      name: key.toUpperCase(),
      title: key,
      logo: `/brand/${key}/logo.svg`,
      theme: key,
      legal: {},
    },
    seo: { index: true, canonical_host: host },
  };
}

const SOUTHGATE = site("southgate", "southgate.test");
const NORTHGATE = site("northgate", "northgate.test");

type Client = ReturnType<typeof createStapelClient>;

function clientFrom(respond: () => Promise<Response>): Client {
  return createStapelClient({
    baseUrl: "https://api.test/auth/api/v1/",
    fetch: respond as unknown as typeof globalThis.fetch,
  });
}

const answering = (body: unknown): Client =>
  clientFrom(() =>
    Promise.resolve(
      new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } })
    )
  );

/** The answer never lands: whatever is on screen IS the first frame. */
const pending = (): Client => clientFrom(() => new Promise<Response>(() => undefined));

const down = (): Client => clientFrom(() => Promise.resolve(new Response("{}", { status: 502 })));

/** What a child sees while rendering, i.e. what an antd theme is built from. */
let rendered: string[] = [];

function Probe(): ReactElement {
  const current = useSite();
  rendered.push(useHostBrand());
  return <span data-testid="brand">{current.brand?.name ?? "none"}</span>;
}

function stampMeta(content: string): void {
  const meta = document.createElement("meta");
  meta.name = "stapel-brand";
  meta.content = content;
  document.head.append(meta);
}

function linkIcon(href: string): void {
  const link = document.createElement("link");
  link.rel = "icon";
  link.setAttribute("href", href);
  document.head.append(link);
}

function attributes(): Record<string, string> {
  return Object.fromEntries([...root.attributes].map((a) => [a.name, a.value]));
}

let observer: MutationObserver;
let written: (string | null)[] = [];

/** Every value `data-brand` has held since the observer started. */
function brandStates(): (string | null)[] {
  for (const _ of observer.takeRecords()) written.push(root.getAttribute("data-brand"));
  return [...new Set(written)];
}

/** Long enough for an answered fetch to reach the tree. */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));

function clearDocument(): void {
  localStorage.clear();
  document.head.innerHTML = "";
  for (const name of root.getAttributeNames()) root.removeAttribute(name);
}

beforeEach(() => {
  clearDocument();
  rendered = [];
  written = [];
  observer = new MutationObserver((records) => {
    for (const _ of records) written.push(root.getAttribute("data-brand"));
  });
  observer.observe(root, { attributes: true, attributeFilter: ["data-brand"] });
});

afterEach(() => {
  observer.disconnect();
  clearDocument();
});

describe("HTML stamped by the server", () => {
  it("renders in the stamped brand from the first render, with no other brand in between", async () => {
    stampMeta("northgate");
    render(
      <SiteProvider client={answering(NORTHGATE)} fallback={SOUTHGATE}>
        <Probe />
      </SiteProvider>
    );
    expect(rendered[0]).toBe("northgate");
    expect(root.dataset.brand).toBe("northgate");

    await waitFor(() => expect(screen.getByTestId("brand").textContent).toBe("NORTHGATE"));
    expect(new Set(rendered)).toEqual(new Set(["northgate"]));
    expect(brandStates()).toEqual(["northgate"]);
  });

  it("holds under StrictMode's double render", () => {
    stampMeta("northgate");
    render(
      <StrictMode>
        <SiteProvider client={pending()} fallback={SOUTHGATE} sites={[SOUTHGATE, NORTHGATE]}>
          <Probe />
        </SiteProvider>
      </StrictMode>
    );
    expect(brandStates()).toEqual(["northgate"]);
    expect(screen.getByTestId("brand").textContent).toBe("NORTHGATE");
  });

  it("keeps a data-brand the server put on <html> itself", () => {
    root.setAttribute("data-brand", "northgate");
    render(
      <SiteProvider client={pending()} fallback={SOUTHGATE}>
        <Probe />
      </SiteProvider>
    );
    expect(rendered[0]).toBe("northgate");
    expect(brandStates()).not.toContain("southgate");
  });

  it("names the brand too when the build carries it in `sites`", () => {
    stampMeta("northgate");
    render(
      <SiteProvider client={pending()} fallback={SOUTHGATE} sites={[SOUTHGATE, NORTHGATE]}>
        <Probe />
      </SiteProvider>
    );
    expect(screen.getByTestId("brand").textContent).toBe("NORTHGATE");
  });

  it("reads an icon link rewritten to another carried brand's logo", () => {
    linkIcon("/brand/northgate/logo.svg");
    render(
      <SiteProvider client={pending()} fallback={SOUTHGATE} sites={[SOUTHGATE, NORTHGATE]}>
        <Probe />
      </SiteProvider>
    );
    expect(rendered[0]).toBe("northgate");
  });
});

describe("the remembered answer", () => {
  it("wears it on the next load, ahead of the stamp, and through an outage", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const first = render(
      <SiteProvider client={answering(NORTHGATE)} fallback={SOUTHGATE}>
        <Probe />
      </SiteProvider>
    );
    await waitFor(() => expect(screen.getByTestId("brand").textContent).toBe("NORTHGATE"));
    first.unmount();
    root.removeAttribute("data-brand");
    brandStates();
    written = [];
    stampMeta("southgate");

    render(
      <SiteProvider client={down()} fallback={SOUTHGATE}>
        <Probe />
      </SiteProvider>
    );
    expect(screen.getByTestId("brand").textContent).toBe("NORTHGATE");
    await waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("brand").textContent).toBe("NORTHGATE");
    expect(brandStates()).toEqual(["northgate"]);
    warn.mockRestore();
  });

  it("is dropped once the answer is the fallback's own brand again", async () => {
    localStorage.setItem("stapel:repo:site:last-good", JSON.stringify(NORTHGATE));
    render(
      <SiteProvider client={answering(SOUTHGATE)} fallback={SOUTHGATE}>
        <Probe />
      </SiteProvider>
    );
    await waitFor(() => expect(screen.getByTestId("brand").textContent).toBe("SOUTHGATE"));
    expect(localStorage.length).toBe(0);
  });

  it("ignores a corrupt entry", () => {
    localStorage.setItem("stapel:repo:site:last-good", "{not json");
    render(
      <SiteProvider client={pending()} fallback={SOUTHGATE}>
        <Probe />
      </SiteProvider>
    );
    expect(root.dataset.brand).toBe("southgate");
  });
});

describe("hostname", () => {
  it("picks the carried site of this host when nothing is remembered or stamped", () => {
    const here = site("northgate", `www.${window.location.hostname}`);
    render(
      <SiteProvider client={pending()} fallback={SOUTHGATE} sites={[SOUTHGATE, here]}>
        <Probe />
      </SiteProvider>
    );
    expect(rendered[0]).toBe("northgate");
  });
});

describe("a single-brand host with no stamp", () => {
  it("ends with the attributes it always had and stores nothing", async () => {
    linkIcon("/brand/southgate/logo.svg");
    const head = document.head.innerHTML;
    render(
      <SiteProvider client={answering(SOUTHGATE)} fallback={SOUTHGATE}>
        <Probe />
      </SiteProvider>
    );
    expect(attributes()).toEqual({ "data-brand": "southgate", lang: "en" });
    await settled();
    expect(attributes()).toEqual({ "data-brand": "southgate", lang: "en" });
    expect(brandStates()).toEqual(["southgate"]);
    expect(document.head.innerHTML).toBe(head);
    expect(localStorage.length).toBe(0);
  });

  it("puts no data-brand on a host with no brand at all", async () => {
    const bare: Site = { ...SOUTHGATE, brand: null };
    render(
      <SiteProvider client={answering(bare)} fallback={bare}>
        <Probe />
      </SiteProvider>
    );
    await settled();
    expect(attributes()).toEqual({ lang: "en" });
    expect(brandStates()).toEqual([]);
  });
});

describe("server rendering", () => {
  it("renders the fallback without a document", () => {
    vi.stubGlobal("document", undefined);
    try {
      const html = renderToString(
        <SiteProvider client={pending()} fallback={SOUTHGATE} sites={[NORTHGATE]}>
          <Probe />
        </SiteProvider>
      );
      expect(html).toContain("SOUTHGATE");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("hydrates the server's markup without a mismatch, then shows the stamped brand", async () => {
    const tree = (
      <SiteProvider client={pending()} fallback={SOUTHGATE} sites={[SOUTHGATE, NORTHGATE]}>
        <Probe />
      </SiteProvider>
    );
    vi.stubGlobal("document", undefined);
    const html = renderToString(tree);
    vi.unstubAllGlobals();

    stampMeta("northgate");
    const container = document.createElement("div");
    container.innerHTML = html;
    document.body.append(container);
    const onRecoverableError = vi.fn();
    const mounted = hydrateRoot(container, tree, { onRecoverableError });

    await waitFor(() => expect(container.textContent).toBe("NORTHGATE"));
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(brandStates()).toEqual(["northgate"]);
    mounted.unmount();
    container.remove();
  });
});
