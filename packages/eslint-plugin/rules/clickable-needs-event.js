// stapel/clickable-needs-event — the ORIGINAL click-only rule id, kept so
// configs that name it keep working. It is `interaction-needs-event` pinned to
// the interaction set it shipped with (scope "legacy": onClick/onSubmit/
// pointer/mouse/touch/key handlers), the same verdicts (plus the leaf principle: a handler merely forwarded to an own component is skipped). New
// configs should use `stapel/interaction-needs-event`, which covers drag and
// drop, gestures, selection controls, key actions and scroll actions as well.
import { createInteractionRule } from "./interaction-needs-event.js";

export default createInteractionRule({ defaultScope: "legacy", legacyId: true });
