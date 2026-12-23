---
"@stapel/notifications-react": minor
---

Push settings without antd: `useDeviceRegistration` (state, `gate`, enable/disable this device, the device list), `usePushPermission` (status with `denied`, `unsupported` and `needs_install` told apart, and `request()`) and `useQuietHours` (the window as a draft with `saveGate` and `save`) are exported from the main entry. `<DeviceRegistration>` and the antd panes are built on them; their props are unchanged. The `DeviceRegistration` bag gains `gate`, `permission` and `enabling`. Turning push on always sends `device_id`, a second press while it runs is ignored, and a permission unblocked in the browser's settings shows without a reload.
