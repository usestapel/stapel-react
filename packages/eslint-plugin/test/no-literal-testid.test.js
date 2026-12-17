import { describe } from "vitest";
import rule from "../rules/no-literal-testid.js";
import { tsxTester } from "./helpers.js";

const IX = "const ix = useInteraction();\n";

describe("no-literal-testid", () => {
  tsxTester().run("stapel/no-literal-testid", rule, {
    valid: [
      // Ids from the seam.
      IX + `const x = <Button {...ix(opened, { onClick: open })} />;`,
      IX + `const x = <span {...ix.mark(status, id)} />;`,
      // The documented wrapper for components that drop a spread id.
      IX + `const { "data-testid": id, ...h } = ix(volumeSet, { onChangeComplete: set }); const x = <div data-testid={id}><Slider {...h} /></div>;`,
      IX + `const m = ix.mark(status); const x = <div data-testid={m["data-testid"]} />;`,
      // Forwarded and computed values cannot be read; testId() is the seam's.
      `function W({ testId }) { return <div data-testid={testId} />; }`,
      `const x = <div data-testid={testId(opened, id)} />;`,
      // Test files are out of scope.
      { code: `const x = <div data-testid="save" />;`, filename: "/app/src/Save.test.tsx" },
      { code: `render(<Comp testId="row" />);`, filename: "/app/src/__tests__/row.tsx" },
      // Other data attributes are not ids.
      `const x = <div data-state="open" />;`,
    ],
    invalid: [
      { code: `const x = <div data-testid="save-button" />;`, errors: [{ messageId: "literal" }] },
      { code: "const x = <li data-testid={`row-${id}`} />;", errors: [{ messageId: "literal" }] },
      { code: `const x = <div data-testid={open ? "panel-open" : "panel"} />;`, errors: [{ messageId: "literal" }] },
      { code: `const x = <Card testId="card" />;`, errors: [{ messageId: "literal" }] },
      { code: `const props = { "data-testid": "menu" };`, errors: [{ messageId: "literal" }] },
      { code: `const x = <div data-testid={id ?? "fallback"} />;`, errors: [{ messageId: "literal" }] },
    ],
  });
});
