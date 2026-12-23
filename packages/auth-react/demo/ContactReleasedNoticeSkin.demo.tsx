/**
 * The one-time notice after a sign-in or a contact change that proved a contact
 * listed, unconfirmed, in another account. A host places it where its people
 * land after signing in; it renders nothing until there is something to say.
 */
import { defineDemo } from "@stapel/showcase";
import { ContactReleasedNotice } from "../src/default/ContactReleasedNotice.js";
import type { StapelUser } from "../src/api/types.js";
import { AuthDemoHarness } from "./_harness.js";
import { ME } from "./fixtures.js";

const USER = ME as unknown as StapelUser;

export default defineDemo({
  id: "auth.contact-released-notice-skin",
  title: "Contact released notice (default skin)",
  description:
    "Says once, until dismissed, that the contact just proven was listed in another account without confirmation, and what to do if that account is yours too.",
  component: ContactReleasedNotice,
  variants: {
    default: {
      description: "Right after the sign-in that proved the contact.",
      step: "visible",
      viewport: "phone",
      render: () => (
        <AuthDemoHarness signedInAs={USER} contactReleased>
          <ContactReleasedNotice />
        </AuthDemoHarness>
      ),
    },
  },
});
