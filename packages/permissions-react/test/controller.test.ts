/**
 * The controller — the Kotlin layer's `PermissionsTest`, test for test, over a
 * fake platform, an in-memory store and a test clock.
 */
import { beforeEach, describe, expect, it } from "vitest";
import {
  createPermissions,
  defineScenario,
  memoryPromptStore,
  NO_PERMISSION_PLATFORM,
  PermissionStatuses,
  withRecord,
  EMPTY_PROMPT_STATE,
  isGranted,
} from "../src/index.js";
import type {
  PermissionPlatform,
  PermissionPrompt,
  PermissionRequestResult,
  PermissionStatus,
  Permissions,
  PromptChoice,
  PromptStep,
  SystemAnswer,
} from "../src/index.js";

const HOUR = 60 * 60 * 1000;

class FakePlatform implements PermissionPlatform {
  statuses = new Map<string, PermissionStatus>();
  answers = new Map<string, PermissionRequestResult>();
  requests: string[] = [];
  previousSeen: (SystemAnswer | null)[] = [];
  settingsOpened = 0;

  status(kind: string, previous: SystemAnswer | null): Promise<PermissionStatus> {
    this.previousSeen.push(previous);
    return Promise.resolve(this.statuses.get(kind) ?? PermissionStatuses.canAsk);
  }

  request(kind: string): Promise<PermissionRequestResult> {
    this.requests.push(kind);
    const result = this.answers.get(kind) ?? {
      status: this.statuses.get(kind) ?? PermissionStatuses.canAsk,
      prompted: false,
    };
    this.statuses.set(kind, result.status);
    return Promise.resolve(result);
  }

  openSettings(): Promise<boolean> {
    this.settingsOpened += 1;
    return Promise.resolve(true);
  }
}

let time = 1_800_000_000_000;
let platform: FakePlatform;
let store: ReturnType<typeof memoryPromptStore>;
let permissions: Permissions;
let shown: [string, PromptStep][];

const messageSent = defineScenario({ id: "notify.message_sent", kind: "notifications", purpose: "opportunistic" });
const questionAsked = defineScenario({ id: "notify.question_asked", kind: "notifications", purpose: "opportunistic" });
const voice = defineScenario({ id: "chat.voice", kind: "microphone", purpose: "essential" });

/** A host on screen whose person answers every prompt with `choose`. */
function host(choose: (prompt: PermissionPrompt) => PromptChoice = () => "secondary"): void {
  permissions.attachHost();
  permissions.subscribe(() => {
    const prompt = permissions.getPrompt();
    if (prompt === null) return;
    shown.push([prompt.scenario.id, prompt.step]);
    queueMicrotask(() => {
      prompt.answer(choose(prompt));
    });
  });
}

async function settle(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
}

beforeEach(() => {
  time = 1_800_000_000_000;
  platform = new FakePlatform();
  store = memoryPromptStore();
  permissions = createPermissions({ platform, store, clock: () => time });
  shown = [];
});

describe("the controller (ported PermissionsTest)", () => {
  it("the first trigger shows at once, then waits its own cooldown", async () => {
    host();
    expect(await permissions.nudge(messageSent)).toEqual({ type: "dismissed", step: "ask", never: false });
    const again = await permissions.nudge(messageSent);
    expect(again.type === "suppressed" && again.reason.type).toBe("cooldown");
    time += 24 * HOUR;
    expect(await permissions.nudge(messageSent)).toEqual({ type: "dismissed", step: "ask", never: false });
    expect(shown).toEqual([
      ["notify.message_sent", "ask"],
      ["notify.message_sent", "ask"],
    ]);
  });

  it("scenarios do not share a cooldown", async () => {
    host();
    await permissions.nudge(messageSent);
    expect(await permissions.nudge(questionAsked)).toEqual({ type: "dismissed", step: "ask", never: false });
  });

  it("a refusal evolves soft, then destructive, then never — per scenario", async () => {
    platform.statuses.set("notifications", PermissionStatuses.denied);
    host();
    expect(await permissions.nudge(messageSent)).toEqual({ type: "dismissed", step: "denied_soft", never: false });
    expect((await permissions.nudge(messageSent)).type).toBe("suppressed");
    time += 24 * HOUR;
    expect(await permissions.nudge(messageSent)).toEqual({ type: "dismissed", step: "denied_destructive", never: true });
    time += 100 * HOUR;
    expect(await permissions.nudge(messageSent)).toEqual({ type: "suppressed", reason: { type: "never" } });
    expect(await permissions.nudge(questionAsked)).toEqual({ type: "dismissed", step: "denied_soft", never: false });
    expect(platform.settingsOpened).toBe(0);
  });

  it("an essential scenario is never suppressed", async () => {
    platform.statuses.set("microphone", PermissionStatuses.denied);
    await store.save(
      withRecord(EMPTY_PROMPT_STATE, voice, {
        lastShown: { denied_soft: time },
        asks: 0,
        deniedShown: 5,
        never: true,
      })
    );
    host(() => "dismiss");
    for (let i = 0; i < 3; i += 1) {
      expect(await permissions.request(voice)).toEqual({ type: "dismissed", step: "denied_soft", never: false });
    }
    expect(shown).toEqual([
      ["chat.voice", "denied_soft"],
      ["chat.voice", "denied_soft"],
      ["chat.voice", "denied_soft"],
    ]);
  });

  it("the refusal step's main button opens the settings where the platform can", async () => {
    platform.statuses.set("microphone", PermissionStatuses.denied);
    host(() => "primary");
    expect(await permissions.request(voice)).toEqual({ type: "settings_opened", opened: true });
    expect(platform.settingsOpened).toBe(1);
  });

  it("on the web (no settings to open) the main button checks again and answers granted when it was turned on", async () => {
    const web: PermissionPlatform = {
      status: () => Promise.resolve(denied ? PermissionStatuses.denied : PermissionStatuses.granted()),
      request: () => Promise.resolve({ status: PermissionStatuses.denied, prompted: false }),
      openSettings: () => Promise.resolve(false),
    };
    let denied = true;
    permissions = createPermissions({ platform: web, store, clock: () => time });
    host(() => {
      denied = false; // the person turned it on in the site settings, then pressed "Check again"
      return "primary";
    });
    expect(await permissions.request(voice)).toEqual({ type: "granted", status: PermissionStatuses.granted() });
  });

  it("a grant outside the layer resets the evolution", async () => {
    platform.statuses.set("notifications", PermissionStatuses.denied);
    host();
    await permissions.nudge(messageSent);
    time += 24 * HOUR;
    await permissions.nudge(messageSent);
    await permissions.system.flushed();
    expect(store.current().scenarios["notify.message_sent"]?.never).toBe(true);
    platform.statuses.set("notifications", PermissionStatuses.granted());
    expect(await permissions.nudge(messageSent)).toEqual({ type: "granted", status: PermissionStatuses.granted() });
    await permissions.system.flushed();
    expect(store.current().scenarios["notify.message_sent"]?.never).toBe(false);
    platform.statuses.set("notifications", PermissionStatuses.denied);
    expect(await permissions.nudge(messageSent)).toEqual({ type: "dismissed", step: "denied_soft", never: false });
  });

  it("continue asks the browser and a grant is the outcome", async () => {
    platform.answers.set("microphone", { status: PermissionStatuses.granted(), prompted: true });
    host(() => "primary");
    expect(await permissions.request(voice)).toEqual({ type: "granted", status: PermissionStatuses.granted() });
    expect(platform.requests).toEqual(["microphone"]);
    expect(await permissions.request(voice)).toEqual({ type: "granted", status: PermissionStatuses.granted() });
    expect(shown).toHaveLength(1);
  });

  it("a refusal for good continues with the refusal step in the same request", async () => {
    platform.answers.set("notifications", { status: PermissionStatuses.denied, prompted: true });
    host(() => "primary");
    expect(await permissions.nudge(messageSent)).toEqual({ type: "settings_opened", opened: true });
    expect(shown).toEqual([
      ["notify.message_sent", "ask"],
      ["notify.message_sent", "denied_soft"],
    ]);
    await permissions.system.flushed();
    expect(store.current().answers.notifications).toBe("final");
  });

  it("a refusal the browser will ask again after (a dismissed prompt) ends the request", async () => {
    platform.answers.set("microphone", { status: PermissionStatuses.canAsk, prompted: true });
    host(() => "primary");
    expect(await permissions.request(voice)).toEqual({ type: "denied", status: PermissionStatuses.canAsk });
    expect(shown).toHaveLength(1);
    await permissions.system.flushed();
    expect(store.current().answers.microphone).toBe("may_ask_again");
    await permissions.status("microphone");
    expect(platform.previousSeen.at(-1)).toBe("may_ask_again");
  });

  it("a prompt that could not be shown records nothing", async () => {
    platform.answers.set("microphone", { status: PermissionStatuses.canAsk, prompted: false });
    host(() => "primary");
    await permissions.request(voice);
    await permissions.system.flushed();
    expect(store.current().answers.microphone).toBeUndefined();
  });

  it("one thing at a time: requests queue, nudges are refused", async () => {
    permissions.attachHost();
    const first = permissions.request(voice);
    await settle();
    const onScreen = permissions.getPrompt();
    expect(onScreen).not.toBeNull();
    expect(await permissions.nudge(messageSent)).toEqual({ type: "suppressed", reason: { type: "busy" } });
    const camera = defineScenario({ id: "profile.photo", kind: "camera", purpose: "essential" });
    const second = permissions.request(camera);
    await settle();
    expect(permissions.getPrompt()).toBe(onScreen);
    onScreen?.answer("secondary");
    expect(await first).toEqual({ type: "dismissed", step: "ask", never: false });
    await settle();
    expect(permissions.getPrompt()?.scenario.id).toBe("profile.photo");
    permissions.getPrompt()?.answer("dismiss");
    expect(await second).toEqual({ type: "dismissed", step: "ask", never: false });
    expect(permissions.getPrompt()).toBeNull();
  });

  it("a transient message holds the prompt back", async () => {
    permissions.attachHost();
    const release = permissions.hold();
    const pending = permissions.nudge(messageSent);
    await settle();
    expect(permissions.getPrompt()).toBeNull();
    release();
    release();
    await settle();
    const prompt = permissions.getPrompt();
    expect(prompt).not.toBeNull();
    prompt?.answer("secondary");
    expect(await pending).toEqual({ type: "dismissed", step: "ask", never: false });
  });

  it("without a host nudges are suppressed and an essential request asks the browser", async () => {
    expect(await permissions.nudge(messageSent)).toEqual({ type: "suppressed", reason: { type: "no_host" } });
    platform.answers.set("microphone", { status: PermissionStatuses.granted(), prompted: true });
    expect(await permissions.request(voice)).toEqual({ type: "granted", status: PermissionStatuses.granted() });
    expect(platform.requests).toEqual(["microphone"]);
  });

  it("a misconfigured kind shows nothing and asks nothing", async () => {
    platform.statuses.set("camera", PermissionStatuses.misconfigured(["secure-context"]));
    host(() => "primary");
    const camera = defineScenario({ id: "profile.photo", kind: "camera", purpose: "essential" });
    expect(await permissions.request(camera)).toEqual({
      type: "suppressed",
      reason: { type: "misconfigured", missing: ["secure-context"] },
    });
    expect(shown).toEqual([]);
    expect(platform.requests).toEqual([]);
  });

  it("the ask cap counts shown ask steps", async () => {
    const capped = defineScenario({ id: "capped", kind: "camera", purpose: "opportunistic", maxAsks: 2 });
    host();
    for (let i = 0; i < 2; i += 1) {
      expect(await permissions.nudge(capped)).toEqual({ type: "dismissed", step: "ask", never: false });
      time += 25 * HOUR;
    }
    expect(await permissions.nudge(capped)).toEqual({ type: "suppressed", reason: { type: "max_asks" } });
  });

  it("unsupported proceeds without a prompt", async () => {
    platform.statuses.set("clipboard-read", PermissionStatuses.unsupported("undetectable"));
    host();
    const paste = defineScenario({ id: "paste", kind: "clipboard-read", purpose: "essential" });
    expect(await permissions.request(paste)).toEqual({
      type: "granted",
      status: PermissionStatuses.unsupported("undetectable"),
    });
    expect(shown).toEqual([]);
  });

  it("the none platform answers unsupported", async () => {
    const none = createPermissions({ platform: NO_PERMISSION_PLATFORM, store: memoryPromptStore(), clock: () => time });
    expect(await none.status("camera")).toEqual(PermissionStatuses.unsupported("no_such_permission"));
    expect(isGranted(await none.request(voice))).toBe(true);
  });
});

describe("web-only: the browser request starts inside the click", () => {
  it("answer('primary') on the ask step reaches the platform before answer() returns", async () => {
    let calledDuringAnswer = false;
    let inside = false;
    const gesture: PermissionPlatform = {
      status: () => Promise.resolve(PermissionStatuses.canAsk),
      request: () => {
        calledDuringAnswer = inside;
        return Promise.resolve({ status: PermissionStatuses.granted(), prompted: true });
      },
      openSettings: () => Promise.resolve(false),
    };
    permissions = createPermissions({ platform: gesture, store, clock: () => time });
    permissions.attachHost();
    const pending = permissions.request(voice);
    await settle();
    const prompt = permissions.getPrompt();
    inside = true;
    prompt?.answer("primary");
    inside = false;
    expect(calledDuringAnswer).toBe(true);
    expect(isGranted(await pending)).toBe(true);
  });

  it("an inline scenario needs its own host, not the dialog host", async () => {
    const inline = defineScenario({
      id: "chat.message_exchanged",
      kind: "notifications",
      purpose: "opportunistic",
      surface: "inline",
    });
    permissions.attachHost();
    expect(await permissions.nudge(inline)).toEqual({ type: "suppressed", reason: { type: "no_host" } });
    const detach = permissions.attachHost({ inline: "chat.message_exchanged" });
    const pending = permissions.nudge(inline);
    await settle();
    expect(permissions.getPrompt()?.scenario.id).toBe("chat.message_exchanged");
    permissions.getPrompt()?.answer("secondary");
    expect((await pending).type).toBe("dismissed");
    detach();
  });

  it("a host that goes away dismisses its pending prompt instead of blocking the queue", async () => {
    const detach = permissions.attachHost();
    const pending = permissions.request(voice);
    await settle();
    expect(permissions.getPrompt()).not.toBeNull();
    detach();
    expect(await pending).toEqual({ type: "dismissed", step: "ask", never: false });
    expect(permissions.getPrompt()).toBeNull();
  });

  it("the prompt state survives a new controller over the same store (the persisted cooldown)", async () => {
    host();
    await permissions.nudge(messageSent);
    await permissions.system.flushed();
    const reloaded = createPermissions({ platform, store, clock: () => time + HOUR });
    reloaded.attachHost();
    const again = await reloaded.nudge(messageSent);
    expect(again).toEqual({
      type: "suppressed",
      reason: { type: "cooldown", step: "ask", until: time + 24 * HOUR },
    });
  });
});
