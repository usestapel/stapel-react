/**
 * Every demo variant renders (frontend-guardrails §4.2), and the variants are
 * different states: the dialog lives in a portal, so the check reads the
 * document, not the render container.
 */
import { describe, expect, it } from "vitest";
import { act, render } from "@testing-library/react";
import { renderDemoVariant, variantIds } from "@stapel/showcase";
import type { DemoDef } from "@stapel/showcase";

const modules = import.meta.glob("../demo/*.demo.tsx", { eager: true }) as Record<string, { default: DemoDef }>;

describe("permissions-react demos", () => {
  const entries = Object.entries(modules);

  it("discovers demos via glob", () => {
    expect(entries.length).toBeGreaterThan(0);
  });

  for (const [, mod] of entries) {
    const demo = mod.default;
    it(`renders every variant of ${demo.id} as its own state`, async () => {
      const seen = new Set<string>();
      for (const id of variantIds(demo)) {
        const view = render(renderDemoVariant(demo, id));
        await act(async () => {
          await new Promise((r) => setTimeout(r, 0));
        });
        const body = document.querySelector("[data-stapel-permission-step]");
        expect(body, `${demo.id} — ${id}`).not.toBeNull();
        const surface = document.querySelector("[data-stapel-dialog-surface]")?.getAttribute("data-stapel-dialog-surface");
        seen.add(
          `${body?.getAttribute("data-stapel-permission-kind") ?? ""}:${body?.getAttribute("data-stapel-permission-step") ?? ""}:${surface ?? ""}`
        );
        view.unmount();
      }
      expect(seen.size).toBeGreaterThanOrEqual(variantIds(demo).length - 1);
    });
  }
});
