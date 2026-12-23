/** The sign-in panel as a host mounts it; the backend is the test's. */
import { version } from "antd";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider, createI18n } from "@stapel/core";
import { AuthPanel } from "../../../src/default/index.js";
import { AuthProvider, createAuthRuntime, registerAuthI18n } from "../../../src/index.js";

const runtime = createAuthRuntime({ baseUrl: "/auth/api", phone: { defaultCountry: "RU" } });
const i18n = createI18n({ locale: "en" });
registerAuthI18n(i18n);

document.documentElement.dataset["antd"] = version;
const root = document.getElementById("root");
if (root === null) throw new Error("no root");
createRoot(root).render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <I18nProvider i18n={i18n}>
      <AuthProvider runtime={runtime}>
        <AuthPanel mode="light" />
      </AuthProvider>
    </I18nProvider>
  </QueryClientProvider>
);
