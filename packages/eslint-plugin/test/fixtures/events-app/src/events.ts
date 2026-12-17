import { defineEvent, defineMark, prop } from "@stapel/analytics";

export const orderOpened = defineEvent({
  name: "orders.list.item.opened",
  description: "An order row was opened",
  props: { state: prop.oneOf(["new", "done"], "Order state") },
});

export const listScrolled = defineEvent({
  name: "orders.list.view.scrolled",
  description: "The order list was scrolled",
  props: { depth: prop.number("Depth bucket"), reached_end: prop.boolean("End reached") },
});

export const orderStatus = defineMark({
  name: "orders.detail.status.shown",
  description: "Status chip",
});

const draftEdited = defineEvent({ name: "orders.note.draft.edited", description: "The order note draft changed" });
export default draftEdited;
