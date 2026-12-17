import { describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { createStapelClient } from "../src/client.js";
import { StapelConfigProvider } from "../src/config.js";
import { StapelProvider } from "../src/provider.js";
import { useTestIds } from "../src/analytics/testIds.js";

const client = createStapelClient({ baseUrl: "https://api.test" });

function read(wrapper?: (props: { children: ReactNode }) => ReactElement): boolean {
  return renderHook(() => useTestIds(), wrapper ? { wrapper } : {}).result.current;
}

describe("test ids switch", () => {
  it("is off without any provider", () => {
    expect(read()).toBe(false);
  });

  it("StapelProvider: off by default, on with testIds", () => {
    expect(read((p) => <StapelProvider client={client}>{p.children}</StapelProvider>)).toBe(false);
    expect(read((p) => <StapelProvider client={client} testIds>{p.children}</StapelProvider>)).toBe(true);
    expect(
      read((p) => <StapelProvider client={client} testIds={false}>{p.children}</StapelProvider>)
    ).toBe(false);
  });

  it("a nested StapelConfigProvider inherits unless it sets the flag", () => {
    expect(
      read((p) => (
        <StapelConfigProvider config={{ client }} testIds>
          <StapelConfigProvider config={{ client }}>{p.children}</StapelConfigProvider>
        </StapelConfigProvider>
      ))
    ).toBe(true);
    expect(
      read((p) => (
        <StapelConfigProvider config={{ client }} testIds>
          <StapelConfigProvider config={{ client }} testIds={false}>
            {p.children}
          </StapelConfigProvider>
        </StapelConfigProvider>
      ))
    ).toBe(false);
  });
});
