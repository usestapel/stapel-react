// @vitest-environment node
/** The headless entry imports and renders where there is no window. */
import { expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createNotificationsRuntime,
  NotificationsProvider,
  useDeviceRegistration,
  useQuietHours,
} from "../src/index.js";

it("server-renders the push hooks without a browser", () => {
  expect(typeof window).toBe("undefined");
  function Probe() {
    const push = useDeviceRegistration();
    const quiet = useQuietHours();
    return <p>{`${push.state} ${push.permission.status} ${quiet.window.status}`}</p>;
  }
  const html = renderToString(
    <QueryClientProvider client={new QueryClient()}>
      <NotificationsProvider runtime={createNotificationsRuntime({ baseUrl: "https://api.example" })}>
        <Probe />
      </NotificationsProvider>
    </QueryClientProvider>
  );
  expect(html).toBe("<p>loading unknown loading</p>");
});
