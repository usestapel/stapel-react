// A consumer suite: one test whose click breaks the seam inside a React event
// handler. With failOnViolations(afterEach) it must fail; without, it passes.
import { afterEach, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { createStapelClient, memoryStorage, StapelConfigProvider } from "@stapel/core";
import { createAnalytics, defineEvent, prop, useInteraction } from "../../src/index.js";
import { failOnViolations } from "../../src/testing.js";

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
if (env?.["STAPEL_FIXTURE_HOOK"] !== "off") failOnViolations(afterEach);
afterEach(cleanup);

const opened = defineEvent({
  name: "appeals.list.item.opened",
  description: "An appeal row was opened",
  props: { state: prop.oneOf(["new", "done"], "Appeal state") },
});

function Row(): ReactElement {
  const ix = useInteraction();
  const bogus = "bogus" as "new";
  return (
    <button type="button" {...ix(opened, { onClick: () => undefined }, { props: { state: bogus } })}>
      go
    </button>
  );
}

it("a click whose props break the seam", () => {
  const analytics = createAnalytics({ consent: "granted", storage: memoryStorage() });
  render(
    <StapelConfigProvider config={{ client: createStapelClient({ baseUrl: "https://api.test" }) }} analytics={analytics}>
      <Row />
    </StapelConfigProvider>
  );
  fireEvent.click(screen.getByText("go"));
  expect(screen.getByText("go")).toBeTruthy();
});
