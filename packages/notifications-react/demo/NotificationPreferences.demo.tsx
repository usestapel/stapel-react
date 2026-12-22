/** Notification preferences — category switches and the quiet-hours window. */
import type { ReactElement } from "react";
import { defineDemo } from "@stapel/showcase";
import type { NotificationPreferences } from "../src/index.js";
import { CategorySwitches, QuietHoursPane } from "../src/default/index.js";
import { NotificationsDemoHarness } from "./_harness.js";
import { DEMO_PREFERENCES } from "./fixtures.js";

function PreferencesDemo(props: { preferences: NotificationPreferences }): ReactElement {
  return (
    <NotificationsDemoHarness seed={{ preferences: props.preferences }}>
      <CategorySwitches />
      <QuietHoursPane deviceTimezone="Europe/Madrid" />
    </NotificationsDemoHarness>
  );
}

/**
 * The two halves of "what reaches me, and when": one push switch per
 * category (a mandatory one locked, its reason beside it), and the one
 * quiet-hours window with the zone it is read in. Both write through
 * `PATCH preferences/` and draw the server's answer.
 */
export default defineDemo({
  id: "notifications.preferences",
  title: "Notification preferences",
  description:
    "Category switches for the push channel (mandatory categories locked with the reason beside them) and the quiet-hours editor: on/off, start and end that may cross midnight, and the time zone — following this device unless pinned.",
  component: QuietHoursPane,
  covers: ["CategorySwitches"],
  tokens: ["surface", "surface-raised", "text", "text-muted", "border-subtle"],
  variants: {
    default: {
      description: "An overnight window following the device's zone, and three categories, one of them mandatory.",
      viewport: "phone",
      step: "overnight",
      render: () => <PreferencesDemo preferences={DEMO_PREFERENCES} />,
    },
    pinned: {
      description: "Quiet hours off, the zone pinned — the window keeps its zone when the phone travels.",
      viewport: "desktop",
      step: "off/pinned",
      render: () => (
        <PreferencesDemo
          preferences={{
            ...DEMO_PREFERENCES,
            quiet_hours: { enabled: false, start: "23:00", end: "06:30", timezone: "Asia/Tokyo" },
          }}
        />
      ),
    },
  },
});
