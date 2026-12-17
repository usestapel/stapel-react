// Does a spread `data-testid` from the seam reach a DOM node on each antd
// component the interaction lint treats as a counting third-party control
// (`@stapel/eslint-plugin` lib/interactions.js COMPONENT_PROPS, plus Button)?
// The table below is the measured answer for the antd version in the lockfile;
// a component that stops (or starts) forwarding fails this test. Calendar,
// Slider and Popconfirm drop it: tag a wrapping element with `ix.mark`, and
// for a confirmation use the skin's SkinConfirm, which owns the DOM.
import { describe, expect, it } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import {
  Button,
  Calendar,
  Cascader,
  Checkbox,
  Collapse,
  ColorPicker,
  DatePicker,
  Input,
  Modal,
  Pagination,
  Popconfirm,
  Radio,
  Rate,
  Segmented,
  Select,
  Slider,
  Steps,
  Switch,
  Table,
  Tabs,
  Tag,
  TimePicker,
  Transfer,
  Tree,
  TreeSelect,
  Upload,
} from "antd";
import { createStapelClient, memoryStorage, StapelConfigProvider } from "@stapel/core";
import { createAnalytics, defineEvent, defineMark, prop, useInteraction } from "../src/index.js";
import { memoryProvider } from "../src/testing.js";
import type { TestIdProps } from "../src/index.js";

// jsdom lacks what antd reads on mount; the same minimal stubs the pairs' setups use.
if (typeof window.matchMedia !== "function") {
  window.matchMedia = (query: string): MediaQueryList =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }) as MediaQueryList;
}
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  } as unknown as typeof ResizeObserver;
}
{
  const realGetComputedStyle = window.getComputedStyle.bind(window);
  window.getComputedStyle = ((elt: Element) =>
    realGetComputedStyle(elt)) as typeof window.getComputedStyle;
}

const client = createStapelClient({ baseUrl: "https://api.test" });
const probe = defineMark({ name: "probe.control.tagged", description: "Forwarding probe" });
const ID = "probe.control.tagged";

type Case = readonly [name: string, forwards: boolean, render: (tag: TestIdProps) => ReactNode];

const options = [
  { value: "a", label: "A" },
  { value: "b", label: "B" },
];

const CASES: readonly Case[] = [
  ["Button", true, (t) => <Button {...t}>b</Button>],
  ["Switch", true, (t) => <Switch {...t} />],
  ["Checkbox", true, (t) => <Checkbox {...t}>c</Checkbox>],
  ["Checkbox.Group", true, (t) => <Checkbox.Group {...t} options={options} />],
  ["Radio", true, (t) => <Radio {...t}>r</Radio>],
  ["Radio.Group", true, (t) => <Radio.Group {...t} options={options} />],
  ["Radio.Button", true, (t) => <Radio.Button {...t} value="a">a</Radio.Button>],
  ["Segmented", true, (t) => <Segmented {...t} options={["a", "b"]} />],
  ["Select", true, (t) => <Select {...t} options={options} />],
  ["TreeSelect", true, (t) => <TreeSelect {...t} treeData={[{ value: "a", title: "A" }]} />],
  ["Cascader", true, (t) => <Cascader {...t} options={options} />],
  ["Tree", true, (t) => <Tree {...t} treeData={[{ key: "a", title: "A" }]} />],
  ["Transfer", true, (t) => <Transfer {...t} dataSource={[{ key: "a", title: "A" }]} />],
  ["Rate", true, (t) => <Rate {...t} />],
  ["Tabs", true, (t) => <Tabs {...t} items={[{ key: "a", label: "A", children: "a" }]} />],
  ["Collapse", true, (t) => <Collapse {...t} items={[{ key: "a", label: "A", children: "a" }]} />],
  ["Steps", true, (t) => <Steps {...t} items={[{ title: "A" }, { title: "B" }]} />],
  ["Calendar", false, (t) => <Calendar {...t} fullscreen={false} />],
  ["DatePicker", true, (t) => <DatePicker {...t} />],
  ["TimePicker", true, (t) => <TimePicker {...t} />],
  ["ColorPicker", true, (t) => <ColorPicker {...t} />],
  ["Slider", false, (t) => <Slider {...t} />],
  ["Upload", true, (t) => <Upload {...t}><button type="button">u</button></Upload>],
  ["Pagination", true, (t) => <Pagination {...t} total={50} />],
  ["Table", true, (t) => <Table {...t} columns={[{ title: "A", dataIndex: "a", key: "a" }]} dataSource={[{ key: "1", a: "x" }]} />],
  ["Tag", true, (t) => <Tag {...t} closable>t</Tag>],
  ["Input", true, (t) => <Input {...t} />],
  ["Input.Search", true, (t) => <Input.Search {...t} />],
  ["Input.TextArea", true, (t) => <Input.TextArea {...t} />],
  ["Input.OTP", true, (t) => <Input.OTP {...t} />],
  ["Modal (open)", true, (t) => <Modal {...t} open title="m">body</Modal>],
  ["Popconfirm (open)", false, (t) => <Popconfirm {...t} open title="p"><button type="button">x</button></Popconfirm>],
];

function Probe(props: { draw: Case[2] }): ReactElement {
  const ix = useInteraction();
  return <>{props.draw(ix.mark(probe))}</>;
}

function renderCase(draw: Case[2]): boolean {
  const view = render(
    <StapelConfigProvider config={{ client }} testIds>
      <Probe draw={draw} />
    </StapelConfigProvider>
  );
  // Portal-rendered components land outside the container: look in the document.
  const found = document.querySelector(`[data-testid="${ID}"]`) !== null;
  view.unmount();
  return found;
}

describe("antd forwards a spread data-testid to a DOM node", () => {
  for (const [name, forwards, draw] of CASES) {
    it(`${name}: ${forwards ? "yes" : "no"}`, () => {
      expect(renderCase(draw)).toBe(forwards);
    });
  }
});

// The sound pattern for a component that drops the id: the id goes on a
// wrapping element, the counting handler on the component itself, so a test
// that locates the wrapper and acts inside it records exactly once.
const volumeSet = defineEvent({
  name: "player.volume.level.set",
  description: "Volume committed",
  props: { level: prop.number("Volume, percent") },
});

describe("Slider through a tagged wrapper", () => {
  it("the wrapper carries the id; acting inside it records exactly once", () => {
    const rec = memoryProvider();
    const analytics = createAnalytics({ providers: { rec }, consent: "granted", storage: memoryStorage() });
    function Volume(): ReactElement {
      const ix = useInteraction();
      const { "data-testid": id, ...handlers } = ix(
        volumeSet,
        { onChangeComplete: (_value: number) => undefined },
        { props: (value: number) => ({ level: value }) }
      );
      return (
        <div data-testid={id}>
          <Slider {...handlers} defaultValue={10} />
        </div>
      );
    }
    const view = render(
      <StapelConfigProvider config={{ client }} analytics={analytics} testIds>
        <Volume />
      </StapelConfigProvider>
    );
    const wrapperEl = view.container.querySelector('[data-testid="player.volume.level.set"]');
    expect(wrapperEl).not.toBeNull();
    const handle = wrapperEl?.querySelector('[role="slider"]');
    expect(handle).not.toBeNull();
    fireEvent.keyDown(handle as Element, { key: "ArrowRight", keyCode: 39 });
    fireEvent.keyUp(handle as Element, { key: "ArrowRight", keyCode: 39 });
    expect(rec.events.map((e) => [e.name, e.props])).toEqual([
      ["player.volume.level.set", { level: 11, kind: "select" }],
    ]);
  });
});
