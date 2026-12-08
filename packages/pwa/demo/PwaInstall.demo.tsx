/**
 * The install ask on both paths, drawn by the permissions layer's rationale
 * surface: Chromium (the main button opens the browser's install dialog) and
 * iOS Safari (no install API — the ask is the Share → Add to Home Screen
 * instructions).
 */
import type { ReactElement, ReactNode } from "react";
import { defineDemo } from "@stapel/showcase";
import { defineScenario, PermissionsProvider, registerPermissionsFloor } from "@stapel/permissions-react";
import { PermissionPromptDialog } from "@stapel/permissions-react/default";
import { PWA_INSTALL_KIND, PwaProvider, pwaI18nBundleEn } from "../src/index.js";

registerPermissionsFloor(pwaI18nBundleEn);

const chromium = defineScenario({ id: "demo.install", kind: PWA_INSTALL_KIND, purpose: "opportunistic", texts: "pwa.install" });
const ios = defineScenario({ id: "demo.install.ios", kind: PWA_INSTALL_KIND, purpose: "opportunistic", texts: "pwa.install.ios" });

function Frame(props: { readonly children: ReactNode }): ReactElement {
  return (
    <PermissionsProvider>
      <PwaProvider>{props.children}</PwaProvider>
    </PermissionsProvider>
  );
}

export default defineDemo({
  id: "pwa.install",
  title: "Install the app (rationale)",
  description:
    "pwa.install as a permission kind: our explanation first, then Chromium's own install dialog — or, on iOS Safari, the Share → Add to Home Screen instructions, because Safari has no install API.",
  component: PwaProvider,
  covers: ["PwaProvider"],
  decorator: (children) => <Frame>{children}</Frame>,
  variants: {
    default: {
      description: "Chromium on a phone: the main button opens the browser's install dialog.",
      viewport: "phone",
      step: "prompt",
      render: () => <PermissionPromptDialog scenario={chromium} step="ask" surface="sheet" onChoice={() => {}} />,
    },
    ios: {
      description: "iOS Safari: the instructions sheet.",
      viewport: "phone",
      step: "ios",
      render: () => <PermissionPromptDialog scenario={ios} step="ask" surface="sheet" onChoice={() => {}} />,
    },
    desktop: {
      description: "Chromium on desktop: the same ask as a modal.",
      viewport: "desktop",
      step: "prompt-modal",
      render: () => <PermissionPromptDialog scenario={chromium} step="ask" surface="modal" onChoice={() => {}} />,
    },
  },
});
