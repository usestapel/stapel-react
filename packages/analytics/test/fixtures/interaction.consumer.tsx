// Type-level consumer fixture for the interaction seam (canon §2.6): an app
// file using every `ix` form. Compiled by tsconfig.consumer.json via
// typedEvents.test.ts; each @ts-expect-error asserts a misuse is rejected.
import type { ChangeEvent, FocusEvent, ReactElement, ReactNode } from "react";
import {
  defineEvent,
  defineMark,
  prop,
  useInteraction,
  useScreenScroll,
} from "../../src/index.js";
import { act, scenario, see, tid } from "../../src/testing.js";
import type { TestPage } from "../../src/testing.js";

const appealOpened = defineEvent({
  name: "appeals.list.item.opened",
  description: "An appeal row was opened",
  props: { state: prop.oneOf(["new", "in_progress"], "Appeal state") },
});
const appealsScrolled = defineEvent({
  name: "appeals.list.scrolled",
  description: "The appeals list scrolled deeper",
  props: {
    depth: prop.number("Deepest bucket reached, percent"),
    reached_end: prop.boolean("The end was reached"),
  },
});
const cardMoved = defineEvent({
  name: "board.card.moved",
  description: "A card was dropped on a column",
  props: { to: prop.id("Target column id") },
});
const cardDropped = defineEvent({
  name: "board.card.dropped",
  description: "A card was dropped; outside any column when to is absent",
  props: { to: prop.optional(prop.id("Target column id")) },
});
const searched = defineEvent({
  name: "appeals.list.search.used",
  description: "Free text: plain track() only",
  props: { q: prop.string("Query") },
});
const replyEdited = defineEvent({ name: "appeals.reply.text.edited", description: "Reply edited" });
const rowSwiped = defineEvent({
  name: "appeals.list.row.swiped",
  description: "A row was swiped to archive",
});
const appealStatus = defineMark({ name: "appeals.detail.status", description: "Status chip" });
const signInSubmit = defineMark({ name: "auth.signin.submit", description: "Sign-in submit" });
const replyDraft = defineMark({ name: "appeals.reply.draft", description: "Reply text field" });

declare function useSwipeable(handlers: { onSwipedLeft?: () => void }): { ref: () => void };

interface DragEndEvent {
  readonly over: { readonly id: string } | null;
}
declare function DndContext(props: {
  onDragEnd?: (e: DragEndEvent) => void;
  children?: ReactNode;
}): ReactElement;

export function AppealRow(props: {
  id: string;
  state: "new" | "in_progress";
  open: () => void;
  submit: () => void;
  onChange: (text: string) => void;
  onDragEnd: (e: DragEndEvent) => void;
}): ReactElement {
  const ix = useInteraction();
  useScreenScroll(appealsScrolled);
  const swipe = useSwipeable(ix.handlers(rowSwiped, { onSwipedLeft: props.open }));
  const testIdOrUndefined: string | undefined = ix.mark(appealStatus)["data-testid"];
  void testIdOrUndefined;
  void swipe;
  return (
    <div {...ix.scroll(appealsScrolled)}>
      <button type="button" {...ix(appealOpened, { onClick: props.open }, { key: props.id, props: { state: props.state } })} />
      <span {...ix.mark(appealStatus, props.id)} />
      <button type="button" {...ix.flow(signInSubmit, { onClick: props.submit })} />
      <textarea {...ix.untracked(replyDraft, "typing", { onChange: (e: { target: { value: string } }) => { props.onChange(e.target.value); } })} />
      <input {...ix.field(replyEdited, { onChange: (e: { target: { value: string } }) => { props.onChange(e.target.value); } })} />
      {/* @ts-expect-error an event with a free-text prop is refused by the seam */}
      <button type="button" {...ix(searched, { onClick: props.open }, { props: { q: "x" } })} />
      <DndContext {...ix(cardMoved, { onDragEnd: props.onDragEnd }, { props: (e) => ({ to: e.over?.id ?? "none" }) })} />
      <DndContext {...ix(cardDropped, { onDragEnd: props.onDragEnd }, { props: (e) => (e.over ? { to: e.over.id } : {}) })} />
      <DndContext {...ix(cardDropped, { onDragEnd: props.onDragEnd })} />
      {/* @ts-expect-error an optional prop keeps its type */}
      <DndContext {...ix(cardDropped, { onDragEnd: props.onDragEnd }, { props: { to: 3 } })} />
      <div {...ix(rowSwiped, { onClick: props.open })} />
      {/* @ts-expect-error the event declares props: opts with props is required */}
      <button type="button" {...ix(appealOpened, { onClick: props.open })} />
      {/* @ts-expect-error "closed" is not a declared state */}
      <button type="button" {...ix(appealOpened, { onClick: props.open }, { props: { state: "closed" } })} />
      {/* @ts-expect-error a mark records nothing: it cannot be passed to ix() */}
      <button type="button" {...ix(appealStatus, { onClick: props.open })} />
      {/* @ts-expect-error an event is not a mark */}
      <span {...ix.mark(appealOpened)} />
      {/* @ts-expect-error the opt-out reason is a closed list */}
      <textarea {...ix.untracked(replyDraft, "because", { onChange: () => undefined })} />
    </div>
  );
}

// @ts-expect-error a mark declares no props
defineMark({ name: "a.b.c", description: "d", props: {} });
// @ts-expect-error the prop name kind is reserved
defineEvent({ name: "a.b.k", description: "d", props: { kind: prop.id("k") } });

export async function scenarioTest(page: TestPage): Promise<void> {
  const [title, details] = scenario({ id: "KEY-1-S01", title: "Opens", tags: ["smoke"] });
  void title;
  void details;
  await act(page, appealOpened, { key: "A1" });
  await see(page, appealStatus, "A1");
  const id: string = tid(appealStatus, 7);
  void id;
}

// A wrapper over a text input passes the DOM event through the field's handlers.
export function TextInput(props: {
  onChange?: (e: ChangeEvent<HTMLInputElement>) => void;
  onBlur?: (e: FocusEvent<HTMLInputElement>) => void;
}): ReactElement {
  const ix = useInteraction();
  const field = ix.field(replyEdited, { onChange: props.onChange, onBlur: props.onBlur });
  const bare = ix.field(replyEdited);
  return (
    <input
      {...field}
      onChange={(e) => {
        field.onChange(e);
        bare.onChange(e);
      }}
      onBlur={(e) => {
        field.onBlur(e);
        bare.onBlur(e, "any", "arguments");
        // @ts-expect-error a typed handler keeps its parameter type
        field.onBlur(42);
      }}
    />
  );
}
