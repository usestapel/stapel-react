/** Entry through an input method: the text arrives as compositions, not keys. */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { setupServer } from "msw/node";
import { Form } from "antd";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { AuthPanel } from "../src/default/index.js";
import { usePhoneEntry } from "../src/phone.js";
import { TotpCodeInput } from "../src/default/TotpCodeInput.js";
import { codeCells, openPhone, phoneField, serve, submit, wrap } from "./entryHarness.js";
import type { Wire } from "./entryHarness.js";
import { Composer, caretAfterDigit, composeEach, composeWhole, digitsBeforeCaret, selectAll, typeText } from "./typing.js";
import type { Engine } from "./typing.js";

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());

const RU = { phone: { defaultCountry: "RU" } };
const pause = (): Promise<unknown> => act(() => new Promise((resolve) => setTimeout(resolve, 60)));
const digits = (field: HTMLInputElement): string => field.value.replace(/[^\d+]/g, "");
const question = (): HTMLElement | null => screen.queryByRole("button", { name: /^Is this \+/ });
const fullWidth = (text: string): string =>
  [...text].map((char) => String.fromCharCode(char.charCodeAt(0) + 0xfee0)).join("");

async function open(): Promise<{ field: HTMLInputElement; wire: Wire }> {
  const wire = serve(server);
  const field = await openPhone(RU);
  act(() => {
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  });
  return { field, wire };
}

describe.each<Engine>(["chromium", "firefox", "safari"])("a composed phone number, %s", (engine) => {
  it.each<[string, (field: HTMLInputElement) => void]>([
    ["per digit", (field) => composeEach(field, "9161234567", engine)],
    ["one growing composition", (field) => composeWhole(field, "9161234567", engine)],
    ["full-width, committed as ASCII", (field) => composeWhole(field, fullWidth("9161234567"), engine, "9161234567")],
    ["full-width throughout", (field) => composeWhole(field, fullWidth("9161234567"), engine)],
  ])("%s, then sent with Enter", async (_name, enter) => {
    const { field, wire } = await open();
    enter(field);
    expect(field.value).toBe("+7 916 123 45 67");
    expect(field.selectionStart).toBe(field.value.length);
    const form = field.closest("form");
    if (form === null) throw new Error("no form");
    fireEvent.submit(form);
    await waitFor(() => expect(wire.requested).toEqual([{ phone: "+79161234567" }]));
  });

  it("in the middle, with the caret after the digit", async () => {
    const { field } = await open();
    typeText(field, "916124567");
    caretAfterDigit(field, 6);
    composeEach(field, "3", engine);
    expect(field.value).toBe("+7 916 123 45 67");
    expect(digitsBeforeCaret(field)).toBe(7);
  });

  it("among equal digits, where only the caret tells the place", async () => {
    const { field } = await open();
    typeText(field, "91111");
    caretAfterDigit(field, 3);
    composeEach(field, "12", engine);
    expect(digits(field)).toBe("+79112111");
    expect(digitsBeforeCaret(field)).toBe(5);
  });

  it("Backspace inside a composition", async () => {
    const { field } = await open();
    new Composer(field, engine).update("9").update("91").update("9").commit("9");
    expect(digits(field)).toBe("+79");
    composeEach(field, "161234567", engine);
    expect(field.value).toBe("+7 916 123 45 67");
  });

  it("a cancelled composition leaves nothing", async () => {
    const { field } = await open();
    typeText(field, "916");
    new Composer(field, engine).update("1").update("12").cancel();
    expect(field.value).toBe("+7 916");
    typeText(field, "1234567");
    expect(field.value).toBe("+7 916 123 45 67");
  });

  it("a blur keeps what was composed", async () => {
    const { field, wire } = await open();
    new Composer(field, engine).update("9").update("91").update("916").blur();
    expect(field.value).toBe("+7 916");
    act(() => field.focus());
    act(() => field.setSelectionRange(field.value.length, field.value.length));
    composeWhole(field, "1234567", engine);
    submit();
    await waitFor(() => expect(wire.requested).toEqual([{ phone: "+79161234567" }]));
  });

  it("over a selection", async () => {
    const { field } = await open();
    typeText(field, "380671234567");
    selectAll(field);
    composeWhole(field, "9161234567", engine);
    expect(field.value).toBe("+7 916 123 45 67");
  });

  it.each<[string, (field: HTMLInputElement) => void]>([
    ["composed per digit", (field) => composeEach(field, "380671234567", engine)],
    ["composed in one go, key by key", (field) => composeWhole(field, "380671234567", engine)],
  ])("a foreign number %s is typed: the field only asks", async (_name, enter) => {
    const { field } = await open();
    enter(field);
    expect(digits(field)).toBe("+7380671234567");
    expect(question()).not.toBeNull();
  });

  it.each<[string, (keyboard: Composer) => void]>([
    ["at once", (keyboard) => keyboard.update("380671234567").commit("380671234567")],
    ["as a suggestion after the first digits", (keyboard) => keyboard.update("3").update("38").commit("380671234567")],
  ])("a foreign number committed %s is an insertion", async (_name, enter) => {
    const { field } = await open();
    enter(new Composer(field, engine));
    expect(field.value).toBe("+380 67 123 4567");
    expect(question()).toBeNull();
  });
});

describe.each<Engine>(["chromium", "firefox", "safari"])("a composed one-time code, %s", (engine) => {
  async function atCode(): Promise<{ cells: HTMLInputElement[]; wire: Wire }> {
    const { field, wire } = await open();
    typeText(field, "9000000000");
    submit();
    const cells = await codeCells(6);
    act(() => cells[0]?.focus());
    return { cells, wire };
  }
  const shown = (cells: readonly HTMLInputElement[]): string => cells.map((cell) => cell.value).join("");
  const first = (cells: readonly HTMLInputElement[]): HTMLInputElement => {
    if (cells[0] === undefined) throw new Error("no cells");
    return cells[0];
  };

  it.each<[string, (cell: HTMLInputElement) => void]>([
    ["per digit", (cell) => composeEach(cell, "123456", engine)],
    ["one growing composition", (cell) => composeWhole(cell, "123456", engine)],
    ["full-width, committed as ASCII", (cell) => composeWhole(cell, fullWidth("123456"), engine, "123456")],
    ["committed at once", (cell) => void new Composer(cell, engine).update("123456").commit("123456")],
    [
      "two compositions",
      (cell) => {
        composeWhole(cell, "123", engine);
        composeWhole(cell, "456", engine);
      },
    ],
  ])("%s is sent once, as composed", async (_name, enter) => {
    const { cells, wire } = await atCode();
    enter(first(cells));
    await waitFor(() => expect(wire.verified).toHaveLength(1));
    await pause();
    expect(wire.verified).toEqual([expect.objectContaining({ code: "123456" })]);
  });

  it("nothing is taken or sent while it is composed", async () => {
    const { cells, wire } = await atCode();
    const keyboard = new Composer(first(cells), engine);
    keyboard.update("1").update("123456");
    await pause();
    expect(wire.verified).toEqual([]);
    expect(document.activeElement).toBe(cells[0]);
    keyboard.update("12").commit("12");
    expect(shown(cells)).toBe("12");
    expect(document.activeElement).toBe(cells[2]);
  });

  it("cancelled, it leaves the cell as it was; letters are not taken", async () => {
    const { cells } = await atCode();
    new Composer(first(cells), engine).update("1").cancel();
    expect(shown(cells)).toBe("");
    composeWhole(first(cells), "ab", engine);
    expect(shown(cells)).toBe("");
    composeEach(first(cells), "1", engine);
    expect(shown(cells)).toBe("1");
  });

  it("a blur keeps what was composed", async () => {
    const { cells, wire } = await atCode();
    new Composer(first(cells), engine).update("1").update("12").blur();
    expect(shown(cells)).toBe("12");
    expect(wire.verified).toEqual([]);
  });
});

describe("a composed authenticator code", () => {
  it.each<Engine>(["chromium", "firefox", "safari"])("becomes ASCII when the composition ends, %s", async (engine) => {
    const onFinish = vi.fn();
    render(
      wrap(
        <Form onFinish={onFinish}>
          <Form.Item name="proof" label="code">
            <TotpCodeInput backup={false} />
          </Form.Item>
        </Form>
      )
    );
    const field = screen.getByLabelText<HTMLInputElement>("code");
    composeWhole(field, fullWidth("123456"), engine);
    expect(field.value).toBe("123456");
    const form = field.closest("form");
    if (form === null) throw new Error("no form");
    fireEvent.submit(form);
    await waitFor(() => expect(onFinish).toHaveBeenCalledWith({ proof: "123456" }));
  });
});

describe("the panel", () => {
  it("a field left during a composition starts clean", async () => {
    serve(server);
    const view = render(wrap(<AuthPanel mode="light" />, RU));
    await screen.findByRole("tab", { name: "Phone" });
    new Composer(await phoneField()).update("9").update("91");
    view.unmount();
    render(wrap(<AuthPanel mode="light" />, RU));
    await screen.findByRole("tab", { name: "Phone" });
    const field = await phoneField();
    expect(field.value).toBe("+7");
    typeText(field, "9161234567");
    expect(field.value).toBe("+7 916 123 45 67");
  });
});

describe("useMaskedInput", () => {
  it("another input taking the place of the composing one starts without its draft", () => {
    function Host({ id }: { readonly id: string }): ReactElement {
      const phone = usePhoneEntry({ country: "RU" });
      return <input key={id} {...phone.input} />;
    }
    const { container, rerender } = render(<Host id="a" />);
    const field = (): HTMLInputElement => {
      const found = container.querySelector("input");
      if (found === null) throw new Error("no field");
      return found;
    };
    act(() => field().focus());
    new Composer(field()).update("9");
    expect(field().value).toBe("+79");
    rerender(<Host id="b" />);
    expect(field().value).toBe("+7");
    typeText(field(), "916");
    expect(field().value).toBe("+7 916");
  });
});
