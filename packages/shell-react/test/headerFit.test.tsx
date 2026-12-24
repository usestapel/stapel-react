/**
 * WHAT GIVES WAY WHEN THE HEADER ROW DOES NOT FIT.
 *
 * The choice is a pure function of widths, tested on its own. jsdom lays
 * nothing out, so the component half stubs the widths by class and reads what
 * the shell declares.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import type { ReactElement } from "react";
import { I18nProvider, createI18n } from "@stapel/core";
import { headerFit, holdTrailingEnd } from "../src/default/headerFit.js";
import {
  HEADER_HEIGHT_DESKTOP,
  HEADER_HEIGHT_PHONE,
  HEADER_HEIGHT_VAR,
  PUBLIC_HEADER_CLASS,
  PublicShell,
} from "../src/default/index.js";
import type { PublicShellProps } from "../src/default/index.js";
import { registerShellI18n } from "../src/i18n/keys.js";

const NEEDS = { roomy: 1000, crowded: 800, line: 600, secondLine: true };

describe("headerFit", () => {
  it("gives way in order as the room runs out", () => {
    const at = (room: number): string => headerFit({ ...NEEDS, room });
    expect([1200, 1000, 999, 800, 799, 600, 599, 0].map(at)).toEqual([
      "row",
      "row",
      "tight",
      "tight",
      "below",
      "below",
      "below scroll",
      "below scroll",
    ]);
  });

  it("changes its answer once per edge over a sweep, in both directions", () => {
    const sweep = Array.from({ length: 1201 }, (_, room) => headerFit({ ...NEEDS, room }));
    const changes = sweep.filter((fit, i) => i > 0 && fit !== sweep[i - 1]);
    expect(changes).toEqual(["below", "tight", "row"]);
  });

  it("never takes a second line in a header whose height is the host's", () => {
    const at = (room: number): string => headerFit({ ...NEEDS, room, secondLine: false });
    expect([1000, 800, 799, 599].map(at)).toEqual(["row", "tight", "tight", "scroll"]);
  });

  it("forgives the rounding of a sum of fractional widths", () => {
    expect(headerFit({ ...NEEDS, room: 999.6 })).toBe("row");
  });
});

describe("holdTrailingEnd", () => {
  const box = (scrollWidth: number, scrollLeft: number): HTMLElement => {
    const node = document.createElement("div");
    Object.defineProperties(node, {
      scrollWidth: { value: scrollWidth },
      clientWidth: { value: 300 },
      scrollLeft: { value: scrollLeft, writable: true },
    });
    return node;
  };

  it("goes to the end at first, and follows it while it stands there", () => {
    const fresh = box(500, 0);
    expect(holdTrailingEnd(fresh, 0)).toBe(200);
    expect(fresh.scrollLeft).toBe(200);
    const grown = box(524, 200);
    holdTrailingEnd(grown, 200);
    expect(grown.scrollLeft).toBe(224);
  });

  it("leaves a box a person has moved, and one with nothing to scroll", () => {
    const moved = box(524, 40);
    holdTrailingEnd(moved, 200);
    expect(moved.scrollLeft).toBe(40);
    expect(holdTrailingEnd(box(300, 0), 200)).toBe(0);
  });
});

/** The stubbed layout: what each box is wide, and how wide the row is. */
const widths = { room: 1000, brand: 100, search: 180, account: 400, accountCrowded: 400, pinnedHeight: 0 };
let resized: Array<() => void> = [];
/** What the observers were told, and whether every width was read with the
 * header marked as being measured. */
let watched: string[] = [];
let unfrozen = 0;

function stubLayout(): void {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
    this: Element
  ) {
    const header = this.closest(`.${PUBLIC_HEADER_CLASS}`);
    const id = this.getAttribute("data-testid") ?? "";
    const crowded = header?.getAttribute("data-crowded") === "true";
    if (id === "public-shell-account" && header?.hasAttribute("data-measuring") !== true) unfrozen++;
    const width =
      this === header
        ? widths.room
        : id === "public-shell-brand"
          ? widths.brand
          : id === "public-shell-search"
            ? widths.search
            : id === "public-shell-account"
              ? crowded
                ? widths.accountCrowded
                : widths.account
              : 0;
    return { width, height: 0 } as DOMRect;
  });
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
    this: HTMLElement
  ) {
    return widths.pinnedHeight || parseFloat(this.style.height) || 0;
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        resized.push(callback);
      }
      observe(box: Element): void {
        watched.push(box.getAttribute("data-testid") ?? "");
      }
      unobserve(): void {}
      disconnect(): void {
        watched = [];
      }
    }
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  resized = [];
  watched = [];
  unfrozen = 0;
  Object.assign(widths, { room: 1000, account: 400, accountCrowded: 400, pinnedHeight: 0 });
});

function shell(props: Partial<PublicShellProps> = {}): ReactElement {
  const i18n = createI18n({ locale: "en" });
  registerShellI18n(i18n);
  return (
    <I18nProvider i18n={i18n}>
      <MemoryRouter>
        <Routes>
          <Route
            element={
              <PublicShell nav={[]} brand="Northgate" searchSlot={<input />} {...props} />
            }
          >
            <Route path="/" element={<div>Page</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </I18nProvider>
  );
}

function mount(props: Partial<PublicShellProps> = {}): HTMLElement {
  Object.defineProperty(window, "innerWidth", { value: 1024, writable: true });
  stubLayout();
  render(shell(props));
  return screen.getByTestId("public-shell-header");
}

function resize(room: number): void {
  widths.room = room;
  act(() => {
    for (const callback of resized) callback();
  });
}

describe("<PublicShell/> — a header row with too much in it", () => {
  it("says nothing while the row fits", () => {
    const header = mount();
    expect(header.hasAttribute("data-crowded")).toBe(false);
    expect(header.style.height).toBe(`${String(HEADER_HEIGHT_DESKTOP)}px`);
    expect(screen.getByTestId("public-shell").style.getPropertyValue(HEADER_HEIGHT_VAR)).toBe("");
  });

  it("never shrinks the brand of a wide row", () => {
    mount();
    expect(screen.getByTestId("public-shell-brand").style.flexShrink).toBe("0");
  });

  it("marks the header, and keeps one row when the host's own rule makes it fit", () => {
    Object.assign(widths, { account: 800, accountCrowded: 300 });
    const header = mount();
    expect(header.getAttribute("data-crowded")).toBe("true");
    expect(header.style.height).toBe(`${String(HEADER_HEIGHT_DESKTOP)}px`);
  });

  it("gives the search a line of its own when it does not, and publishes the height", () => {
    Object.assign(widths, { account: 800, accountCrowded: 800 });
    const header = mount();
    const height = `${String(HEADER_HEIGHT_DESKTOP + HEADER_HEIGHT_PHONE)}px`;
    expect(header.style.height).toBe(height);
    expect(screen.getByTestId("public-shell").style.getPropertyValue(HEADER_HEIGHT_VAR)).toBe(
      height
    );
  });

  it("settles on one row when a host's sheet fixes the header's height", () => {
    // Whatever the shell writes inline, the box stays at the host's number.
    Object.assign(widths, {
      account: 800,
      accountCrowded: 800,
      pinnedHeight: HEADER_HEIGHT_DESKTOP,
    });
    const header = mount();
    expect(header.getAttribute("data-crowded")).toBe("true");
    expect(header.style.height).toBe(`${String(HEADER_HEIGHT_DESKTOP)}px`);
  });

  it("follows a resize both ways and leaves nothing behind", () => {
    const header = mount();
    const declared = (): string[][] =>
      [header, ...header.querySelectorAll<HTMLElement>("[data-testid]")].map((box) =>
        box.style.cssText
          .split(";")
          .map((rule) => rule.trim())
          .sort()
      );
    const before = declared();
    resize(600);
    expect(header.getAttribute("data-crowded")).toBe("true");
    expect(declared()).not.toEqual(before);
    resize(1000);
    expect(header.hasAttribute("data-crowded")).toBe(false);
    expect(declared()).toEqual(before);
  });

  it("follows an account area that grows in a row of the same width", () => {
    // 1000 of room, 100 of brand, two gaps of 16: a slot of 180 fits beside
    // 688 and not beside 689.
    const header = mount();
    widths.account = 688;
    resize(1000);
    expect(header.hasAttribute("data-crowded")).toBe(false);
    widths.account = 689;
    resize(1000);
    expect(header.getAttribute("data-crowded")).toBe("true");
  });

  it("lets go of the boxes while its answer resizes them, and takes hold in the next frame", () => {
    const frames: FrameRequestCallback[] = [];
    mount();
    vi.stubGlobal("requestAnimationFrame", (next: FrameRequestCallback) => frames.push(next));
    vi.stubGlobal("cancelAnimationFrame", () => undefined);
    const held = watched;
    expect(held).toEqual([
      "public-shell-header",
      "public-shell-brand",
      "public-shell-search",
      "public-shell-account",
    ]);
    resize(600);
    expect(watched).toEqual([]);
    frames.shift()?.(0);
    expect(watched).toEqual(held);
    // The delivery a hold starts with has nothing new to say: it settles.
    resize(600);
    expect(watched).toEqual(held);
    expect(frames).toEqual([]);
  });

  it("reads a host's rule at its end value, whatever transition it has", () => {
    const header = mount();
    resize(600);
    expect(unfrozen).toBe(0);
    expect(header.hasAttribute("data-measuring")).toBe(false);
    const sheet = [...document.querySelectorAll("style")].map((s) => s.textContent).join("");
    expect(sheet).toContain(
      `.${PUBLIC_HEADER_CLASS}[data-measuring] *{transition-duration:0s!important;transition-delay:0s!important}`
    );
  });

  it("keeps the search field mounted across the change", () => {
    mount();
    const field = screen.getByRole("textbox");
    resize(600);
    expect(screen.getByRole("textbox")).toBe(field);
  });
});
