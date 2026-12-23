/**
 * The sign-in panel as a host mounts it, or with `?form` the code field in a
 * form, where a full row stays. The backend is the test's.
 */
import { useState } from "react";
import type { ReactElement } from "react";
import { Button, Form, version } from "antd";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider, createI18n } from "@stapel/core";
import { AuthPanel } from "../../../src/default/index.js";
import { OtpField } from "../../../src/default/OtpField.js";
import { AuthProvider, createAuthRuntime, registerAuthI18n } from "../../../src/index.js";

const runtime = createAuthRuntime({ baseUrl: "/auth/api", phone: { defaultCountry: "RU" } });
const i18n = createI18n({ locale: "en" });
registerAuthI18n(i18n);

function CodeForm(): ReactElement {
  const [code, setCode] = useState("");
  return (
    <Form onFinish={(entered: { code?: string }) => setCode(entered.code ?? "")}>
      <Form.Item name="code">
        <OtpField aria-label="Code" autoFocus />
      </Form.Item>
      <Button htmlType="submit">Go</Button>
      <output>{code}</output>
    </Form>
  );
}

document.documentElement.dataset["antd"] = version;
const root = document.getElementById("root");
if (root === null) throw new Error("no root");
createRoot(root).render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <I18nProvider i18n={i18n}>
      <AuthProvider runtime={runtime}>
        {location.search === "?form" ? <CodeForm /> : <AuthPanel mode="light" />}
      </AuthProvider>
    </I18nProvider>
  </QueryClientProvider>
);
