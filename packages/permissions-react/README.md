# @stapel/permissions-react

One permissions layer for React apps: a rationale before every browser prompt,
essential vs opportunistic asks, per-scenario 24 h cooldowns, a refusal that
evolves into "don't show again", statuses as data. The web port of the
Kotlin `stapel-permissions` layer. See [MODULE.md](./MODULE.md).

```tsx
import { PermissionsProvider, defineScenario, isGranted, usePermissions } from "@stapel/permissions-react";
import { PermissionsHost } from "@stapel/permissions-react/default";

const camera = defineScenario({ id: "scan.receipt", kind: "camera", purpose: "essential" });

function ScanButton(props: { readonly onReady: () => void }) {
  const permissions = usePermissions();
  const scan = () =>
    void permissions.request(camera).then((outcome) => {
      if (isGranted(outcome)) props.onReady();
    });
  return (
    <button type="button" onClick={scan}>
      Scan
    </button>
  );
}

<PermissionsProvider>
  <App />
  <PermissionsHost />
</PermissionsProvider>;
```

Copy: the English floor is built in; Russian and Spanish are opt-in subpaths —
`engine.registerBundle("ru", permissionsI18nBundleRu)` from
`@stapel/permissions-react/i18n/ru` (`/i18n/es` likewise).
