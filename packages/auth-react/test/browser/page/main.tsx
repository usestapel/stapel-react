/**
 * The sign-in panel as a host mounts it, with `?form` the code field in a form,
 * where a full row stays, or with `?contact` the email card of the settings for
 * the account the backend names. The backend is the test's.
 */
import { useState } from "react";
import type { ReactElement } from "react";
import { Button, Form, version } from "antd";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider, createI18n } from "@stapel/core";
import { AuthPanel, AuthenticatorChangePanel } from "../../../src/default/index.js";
import { OtpField } from "../../../src/default/OtpField.js";
import { AuthProvider, createAuthRuntime, registerAuthI18n } from "../../../src/index.js";
import type { StapelUser } from "../../../src/index.js";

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

async function screen(): Promise<ReactElement> {
  if (location.search === "?form") return <CodeForm />;
  if (location.search !== "?contact") return <AuthPanel mode="light" />;
  const user = (await (await fetch("/auth/api/me/")).json()) as StapelUser;
  runtime.session.adopt({ status: "LOGGED_IN", user, tokens: { access: "a", refresh: "r" } });
  return <AuthenticatorChangePanel channel="email" />;
}

document.documentElement.dataset["antd"] = version;
const root = document.getElementById("root");
if (root === null) throw new Error("no root");
createRoot(root).render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <I18nProvider i18n={i18n}>
      <AuthProvider runtime={runtime}>{await screen()}</AuthProvider>
    </I18nProvider>
  </QueryClientProvider>
);
