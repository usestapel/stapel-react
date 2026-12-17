import { defineEvent, defineMark, prop } from "@stapel/analytics";

export const appealOpened = defineEvent({
  name: "appeals.list.item.opened",
  description: "An appeal row was opened",
  props: { state: prop.oneOf(["new", "done"], "Appeal state") },
});

export const listScrolled = defineEvent({
  name: "appeals.list.view.scrolled",
  description: "The appeal list was scrolled",
  props: { depth: prop.number("Depth bucket"), reached_end: prop.boolean("End reached") },
});

export const appealStatus = defineMark({
  name: "appeals.detail.status.shown",
  description: "Status chip",
});

const draftEdited = defineEvent({ name: "appeals.reply.draft.edited", description: "The reply draft changed" });
export default draftEdited;
