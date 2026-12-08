/**
 * The chat's notification ask on the permissions layer: the browser's answer
 * turns the line into the refusal sentence, the 24 h cooldown is the
 * scenario's (it survives a remount), and a browser that already refused gets
 * the sentence that says where the switch is — never an Allow that cannot work.
 */
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { PermissionBag, PermissionStatus as BagStatus } from "@stapel/core";
import {
  createPermissions,
  memoryPromptStore,
  PermissionsProvider,
  PermissionStatuses,
} from "@stapel/permissions-react";
import { ChatNotificationsPrompt } from "../src/default/index.js";
import { TestHarness, mockServer } from "./harness.js";

function bag(status: BagStatus, answer: BagStatus): PermissionBag {
  return {
    kind: "notifications",
    status,
    supported: true,
    asking: false,
    request: vi.fn(async () => answer),
    refresh: () => {},
  };
}

/** Mount the ask and drive it past its value moment. */
async function atValueMoment(element: (seq: number) => ReactElement): Promise<{ unmount: () => void }> {
  const view = render(element(1));
  view.rerender(element(2));
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  return view;
}

describe("the chat ask on the permissions layer", () => {
  it("Allow → the browser refuses: the line says where the switch is, Allow is gone, onResolved(false)", async () => {
    const onResolved = vi.fn();
    const permission = bag("prompt", "denied");
    await atValueMoment((seq) => (
      <TestHarness server={mockServer({})} realtime={{ socketUrl: null }}>
        <ChatNotificationsPrompt lastSeq={seq} ready permission={permission} onResolved={onResolved} />
      </TestHarness>
    ));
    await act(async () => {
      fireEvent.click(screen.getByTestId("chat-notifications-allow"));
      await new Promise((r) => setTimeout(r, 0));
    });
    const line = screen.getByTestId("chat-notifications-prompt");
    expect(line.getAttribute("data-stapel-permission-step")).toBe("denied_soft");
    expect(screen.queryByTestId("chat-notifications-allow")).toBeNull();
    expect(line.textContent).toContain("site settings");
    expect(onResolved).toHaveBeenCalledWith(false);
  });

  it("Allow → granted: the line closes and onResolved(true)", async () => {
    const onResolved = vi.fn();
    await atValueMoment((seq) => (
      <TestHarness server={mockServer({})} realtime={{ socketUrl: null }}>
        <ChatNotificationsPrompt lastSeq={seq} ready permission={bag("prompt", "granted")} onResolved={onResolved} />
      </TestHarness>
    ));
    await act(async () => {
      fireEvent.click(screen.getByTestId("chat-notifications-allow"));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(screen.queryByTestId("chat-notifications-prompt")).toBeNull();
    expect(onResolved).toHaveBeenCalledWith(true);
  });

  it("dismissed once, the ask waits its 24 h — across a remount, because the cooldown is stored", async () => {
    let now = 1_800_000_000_000;
    const permissions = createPermissions({
      platform: {
        status: () => Promise.resolve(PermissionStatuses.canAsk),
        request: () => Promise.resolve({ status: PermissionStatuses.canAsk, prompted: true }),
        openSettings: () => Promise.resolve(false),
      },
      store: memoryPromptStore(),
      clock: () => now,
    });
    const ui = (seq: number) => (
      <TestHarness server={mockServer({})} realtime={{ socketUrl: null }}>
        <PermissionsProvider permissions={permissions}>
          <ChatNotificationsPrompt lastSeq={seq} ready />
        </PermissionsProvider>
      </TestHarness>
    );
    let view = await atValueMoment(ui);
    fireEvent.click(screen.getByTestId("chat-notifications-dismiss"));
    expect(screen.queryByTestId("chat-notifications-prompt")).toBeNull();
    view.unmount();
    now += 60 * 60 * 1000;
    view = await atValueMoment(ui);
    expect(screen.queryByTestId("chat-notifications-prompt")).toBeNull();
    view.unmount();
    now += 24 * 60 * 60 * 1000;
    await atValueMoment(ui);
    expect(screen.queryByTestId("chat-notifications-prompt")).not.toBeNull();
  });

  it("a browser that already refused gets the refusal sentence at the value moment, with no Allow", async () => {
    await atValueMoment((seq) => (
      <TestHarness server={mockServer({})} realtime={{ socketUrl: null }}>
        <ChatNotificationsPrompt lastSeq={seq} ready permission={bag("denied", "denied")} />
      </TestHarness>
    ));
    expect(screen.getByTestId("chat-notifications-prompt").getAttribute("data-stapel-permission")).toBe("denied");
    expect(screen.queryByTestId("chat-notifications-allow")).toBeNull();
  });

  it("offered={false} never asks", async () => {
    const permission = bag("prompt", "granted");
    await atValueMoment((seq) => (
      <TestHarness server={mockServer({})} realtime={{ socketUrl: null }}>
        <ChatNotificationsPrompt lastSeq={seq} ready offered={false} permission={permission} />
      </TestHarness>
    ));
    expect(screen.queryByTestId("chat-notifications-prompt")).toBeNull();
  });
});
