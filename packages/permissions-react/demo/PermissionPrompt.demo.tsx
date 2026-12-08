/**
 * The rationale surface in each of its three steps, at the widths where it
 * changes shape: a bottom sheet with stacked buttons on a phone, a modal with
 * a button row on desktop. The live variant runs the real controller over a
 * demo platform, so pressing the main button walks ask → (browser refuses)
 * → the soft refusal step.
 */
import { useEffect, useState } from "react";
import type { ReactElement } from "react";
import { defineDemo } from "@stapel/showcase";
import {
  createPermissions,
  defineScenario,
  memoryPromptStore,
  PermissionsProvider,
  PermissionStatuses,
} from "../src/index.js";
import type { PermissionStatus } from "../src/index.js";
import { PermissionPromptDialog, PermissionsHost } from "../src/default/index.js";

const notify = defineScenario({ id: "demo.notify_replies", kind: "notifications", purpose: "opportunistic" });
const voice = defineScenario({ id: "demo.voice", kind: "microphone", purpose: "essential" });
const location = defineScenario({ id: "demo.nearby", kind: "location.when_in_use", purpose: "opportunistic" });

/** The controller over a platform that refuses once asked — the path a demo can photograph. */
function LiveFlow(): ReactElement {
  const [permissions] = useState(() => {
    let status: PermissionStatus = PermissionStatuses.canAsk;
    return createPermissions({
      platform: {
        status: () => Promise.resolve(status),
        request: () => {
          status = PermissionStatuses.denied;
          return Promise.resolve({ status, prompted: true });
        },
        openSettings: () => Promise.resolve(false),
      },
      store: memoryPromptStore(),
    });
  });
  useEffect(() => {
    void permissions.nudge(notify);
  }, [permissions]);
  return (
    <PermissionsProvider permissions={permissions}>
      <PermissionsHost />
    </PermissionsProvider>
  );
}

export default defineDemo({
  id: "permissions.prompt",
  title: "Permission rationale (default skin)",
  description:
    "Our own explanation before the browser's one-attempt prompt: icon, title, reason and two buttons. A sheet on a phone, a modal on desktop. Refusal steps say where the site settings are, because the web cannot open them.",
  component: PermissionPromptDialog,
  covers: ["PermissionsHost", "PermissionsProvider"],
  tokens: ["brand", "brand-subtle"],
  variants: {
    default: {
      description: "Ask step on a phone: a bottom sheet, the main button on top, full width.",
      viewport: "phone",
      step: "ask",
      render: () => <PermissionPromptDialog scenario={notify} step="ask" surface="sheet" onChoice={() => {}} />,
    },
    desktop: {
      description: "The same ask on desktop: a centred modal, the buttons in a row at the end.",
      viewport: "desktop",
      step: "ask-modal",
      render: () => <PermissionPromptDialog scenario={voice} step="ask" surface="modal" onChoice={() => {}} />,
    },
    deniedSoft: {
      description: "The first refusal step: how to turn it back on in the site settings, then check again.",
      viewport: "phone",
      step: "denied_soft",
      render: () => <PermissionPromptDialog scenario={location} step="denied_soft" surface="sheet" onChoice={() => {}} />,
    },
    deniedDestructive: {
      description: "Later refusals of an opportunistic scenario: the secondary button becomes 'Don't show again'.",
      viewport: "phone",
      step: "denied_destructive",
      render: () => (
        <PermissionPromptDialog scenario={notify} step="denied_destructive" surface="sheet" onChoice={() => {}} />
      ),
    },
    live: {
      description: "The real controller: press Continue and the demo browser refuses, so the soft refusal step follows.",
      viewport: "phone",
      step: "controller",
      render: () => <LiveFlow />,
    },
  },
});
