# @stapel/pwa

The installable web app, opt-in and off by default: a typed manifest builder
and Vite plugin (manifest, icons, theme colour, service worker), the install
flow as a permissions-layer kind (Chromium's install dialog, iOS Safari's
Add to Home Screen instructions), web push after install, the app badge,
shortcuts and share target. See [MODULE.md](./MODULE.md).

```tsx
import { PermissionsProvider } from "@stapel/permissions-react";
import { PermissionsHost } from "@stapel/permissions-react/default";
import { PwaProvider, usePwa } from "@stapel/pwa";

function InstallButton() {
  const pwa = usePwa();
  if (pwa.install !== "prompt" && pwa.install !== "ios") return null;
  return (
    <button type="button" onClick={() => void pwa.requestInstall()}>
      Install
    </button>
  );
}

<PermissionsProvider>
  <PwaProvider enabled>
    <InstallButton />
    <PermissionsHost />
  </PwaProvider>
</PermissionsProvider>;
```

`usePwa().registration` is null until the service worker is active. Push needs
an active worker: `enablePush` and the token seams wait for one for about 10 s,
then refuse with an error named `ServiceWorkerNotActiveError`.
