/**
 * Editing a published listing whose draft twin was never (fully) written.
 *
 * `GET /{pk}/draft/` answers 200 with the column defaults (`""`, `{}`, `[]`,
 * `null`) for a twin field nobody wrote, so a successful read is not evidence
 * that the twin holds the listing. An empty twin field shows the published
 * value, unless the composer recorded that the person cleared it.
 */
import { describe, expect, it } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { actionAvailable } from "@stapel/core";
import { ListingComposerPage } from "../src/default/index.js";
import type { ListingDraft } from "../src/index.js";
import { CLEARED_FIELDS_META_KEY } from "../src/model/draft.js";
import { TestProviders, mockServer } from "./harness.js";
import type { MockServer } from "./harness.js";
import { DRAFT, FEATURES, detail } from "./fixtures.js";

const GALLERY = { refs: ["image/9f2c1a"], settled: actionAvailable() };

/** The twin exactly as the serializer spells one nobody has written. */
const EMPTY_TWIN: ListingDraft = {
  ...DRAFT,
  title_draft: "",
  description_draft: "",
  price_draft: null,
  images_draft: [],
  location_id_draft: "",
  location_label_draft: "",
  lat_draft: null,
  lon_draft: null,
  features_draft: {},
  draft_meta: {},
};

/** A backend that stores what `save-draft` sends: fields replace, and
 * `draft_meta` merges at the top level. */
function statefulServer(initial: ListingDraft): MockServer {
  let twin: Record<string, unknown> = { ...initial };
  return mockServer({
    "/listings/42/": { body: detail({ id: 42 }) },
    "/listings/42/draft/": () => ({ body: twin }),
    "/listings/42/save-draft/": (call) => {
      const body = call.body as Record<string, unknown>;
      twin = {
        ...twin,
        ...body,
        draft_meta: {
          ...(twin["draft_meta"] as Record<string, unknown>),
          ...(body["draft_meta"] as Record<string, unknown> | undefined),
        },
      };
      return { body: twin };
    },
  });
}

function open(server: MockServer, images: typeof GALLERY | undefined = GALLERY) {
  return render(
    <TestProviders server={server}>
      <ListingComposerPage
        listingId={42}
        features={FEATURES}
        {...(images !== undefined ? { images } : {})}
      />
    </TestProviders>
  );
}

function input(name: "title" | "description" | "price"): HTMLInputElement {
  return screen.getByTestId<HTMLInputElement>(`listings-composer-${name}`);
}

async function pressSave(): Promise<void> {
  await waitFor(() => {
    expect(input("price").value).not.toBe("");
  });
  await act(async () => {
    fireEvent.click(screen.getByTestId("listings-composer-save"));
  });
}

async function savedBody(
  server: MockServer,
  count = 1
): Promise<Record<string, unknown>> {
  await waitFor(() => {
    expect(server.matching("/listings/42/save-draft/")).toHaveLength(count);
  });
  return server.lastBody("/listings/42/save-draft/") as Record<string, unknown>;
}

describe("an unwritten twin field does not mask the published value", () => {
  it("shows the published values when /draft/ answers with an empty twin", async () => {
    const server = statefulServer(EMPTY_TWIN);
    render(
      <TestProviders server={server}>
        <ListingComposerPage listingId={42} features={FEATURES} />
      </TestProviders>
    );
    await waitFor(() => {
      expect(input("title").value).toBe("Bosch GSB 1200");
    });
    expect(input("description").value).toBe("Barely used, one owner.");
    expect(input("price").value).toBe("4500.00");

    await pressSave();
    const body = await savedBody(server);
    expect(body).toMatchObject({
      title_draft: "Bosch GSB 1200",
      images_draft: ["image/9f2c1a"],
      location_id_draft: "ru-kzn",
      location_label_draft: "Kazan",
      lat_draft: "55.796100",
      lon_draft: "49.106400",
      features_draft: { power: { type: "int", value: 1200 } },
    });
    expect(body).not.toHaveProperty("draft_meta");
  });

  it("decides per field: what the twin holds wins, the rest is published", async () => {
    const server = statefulServer({
      ...EMPTY_TWIN,
      description_draft: "Rewritten and not published yet.",
      images_draft: ["image/new"],
      features_draft: { power: { type: "int", value: 900 } },
    });
    render(
      <TestProviders server={server}>
        <ListingComposerPage listingId={42} features={FEATURES} />
      </TestProviders>
    );
    await waitFor(() => {
      expect(input("description").value).toBe("Rewritten and not published yet.");
    });
    expect(input("title").value).toBe("Bosch GSB 1200");

    await pressSave();
    expect(await savedBody(server)).toMatchObject({
      images_draft: ["image/new"],
      features_draft: { power: { type: "int", value: 900 } },
    });
  });
});

describe("a deliberately cleared field stays cleared", () => {
  it("survives a save and a reopen, and is forgotten once refilled", async () => {
    const server = statefulServer(EMPTY_TWIN);
    const first = open(server);
    await waitFor(() => {
      expect(input("description").value).toBe("Barely used, one owner.");
    });
    fireEvent.change(input("description"), { target: { value: "" } });
    await act(async () => {
      fireEvent.blur(input("description"));
    });
    const cleared = await savedBody(server);
    expect(cleared["description_draft"]).toBe("");
    expect(cleared["draft_meta"]).toEqual({
      [CLEARED_FIELDS_META_KEY]: ["description"],
    });
    first.unmount();

    open(server);
    await waitFor(() => {
      expect(input("title").value).toBe("Bosch GSB 1200");
    });
    expect(input("description").value).toBe("");

    fireEvent.change(input("description"), { target: { value: "Back again." } });
    await act(async () => {
      fireEvent.blur(input("description"));
    });
    const refilled = await savedBody(server, 2);
    expect(refilled["description_draft"]).toBe("Back again.");
    expect(refilled["draft_meta"]).toEqual({ [CLEARED_FIELDS_META_KEY]: [] });
  });
});

describe("a form that has not been filled in yet writes nothing", () => {
  it("does not save blanks over the row while /draft/ is still in flight", async () => {
    const base = statefulServer({ ...EMPTY_TWIN, title_draft: "Draft title" });
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const server: MockServer = {
      ...base,
      fetch: async (request, init) => {
        const url = request instanceof Request ? request.url : String(request);
        if (url.endsWith("/listings/42/draft/")) await held;
        return base.fetch(request, init);
      },
    };
    open(server);
    await waitFor(() => {
      expect(server.matching("/listings/42/")).toHaveLength(1);
    });
    await act(async () => {
      fireEvent.blur(input("title"));
    });
    expect(server.matching("/listings/42/save-draft/")).toHaveLength(0);

    release();
    await waitFor(() => {
      expect(input("title").value).toBe("Draft title");
    });
    await act(async () => {
      fireEvent.blur(input("title"));
    });
    expect((await savedBody(server))["title_draft"]).toBe("Draft title");
  });

  it("does not save blanks over a listing it could not read", async () => {
    const server = mockServer({
      "/listings/42/": { status: 500, body: {} },
      "/listings/42/draft/": { body: EMPTY_TWIN },
      "/listings/42/save-draft/": { body: DRAFT },
    });
    open(server);
    await waitFor(() => {
      expect(server.matching("/listings/42/")).toHaveLength(1);
    });
    await act(async () => {
      fireEvent.blur(input("title"));
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(server.matching("/listings/42/save-draft/")).toHaveLength(0);
  });
});
