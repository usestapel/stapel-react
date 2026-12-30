/**
 * The sign-in panel as a host mounts it, with `?form` the code field in a form,
 * where a full row stays, or with `?contact` the email card of the settings
 * (`?contact=phone`: the phone card) for the account the backend names. `&antd` draws the cells with antd's own field.
 * With `?panel=` one of the panels of {@link PANELS}, without the slots of a dev build.
 * `&initial=` is the capabilities document the host hands in.
 * With `?sign-up` the sign-up by password, `&lang=` and `&dark` for its look.
 * The backend is the test's.
 */
import { useState } from "react";
import type { ReactElement } from "react";
import { Button, Form, version } from "antd";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider, createI18n } from "@stapel/core";
import { AuthPanel, AuthenticatorChangePanel, PasswordChangePanel, TotpManager } from "../../../src/default/index.js";
import { OtpField } from "../../../src/default/OtpField.js";
import { AuthProvider, createAuthRuntime, registerAuthI18n } from "../../../src/index.js";
import { authI18nBundleRu } from "../../../src/i18n/ru.js";
import type { Capabilities, StapelUser } from "../../../src/index.js";

const query = new URLSearchParams(location.search);
const runtime = createAuthRuntime({
  baseUrl: "/auth/api",
  phone: { defaultCountry: "RU" },
  codeCells: query.has("antd") ? "antd" : undefined,
  ...(query.has("initial") && { capabilities: { initial: JSON.parse(query.get("initial") ?? "") as Capabilities } }),
});
const i18n = createI18n({ locale: query.get("lang") ?? "en" });
registerAuthI18n(i18n);
i18n.registerBundle("ru", authI18nBundleRu);

function CodeForm(): ReactElement {
  const [code, setCode] = useState("");
  return (
    <Form onFinish={(entered: { code?: string }) => setCode(entered.code ?? "")}>
      <Form.Item name="code">
        <OtpField aria-label="Code" length={6} autoFocus />
      </Form.Item>
      <Button htmlType="submit">Go</Button>
      <output>{code}</output>
    </Form>
  );
}

/** The host's side of a sign-up: where it goes, and how many times it was sent there. */
function SignUp(): ReactElement {
  const [left, setLeft] = useState(0);
  return (
    <>
      <AuthPanel
        mode={query.has("dark") ? "dark" : "light"}
        variant="register"
        registrationAnchors={["password"]}
        brand={<strong>Example</strong>}
        legal={null}
        onAuthenticated={() => setLeft((times) => times + 1)}
      />
      {left > 0 && <output>{left}</output>}
    </>
  );
}

const mode = query.has("dark") ? "dark" : "light";
const slots = { mode, brand: <strong>Example</strong>, legal: null } as const;
const PANELS: Readonly<Record<string, ReactElement>> = {
  "sign-in": <AuthPanel {...slots} />,
  "sign-up": <AuthPanel {...slots} variant="register" />,
  "password-change": <PasswordChangePanel />,
  totp: <TotpManager />,
};

async function screen(): Promise<ReactElement> {
  if (query.has("form")) return <CodeForm />;
  if (query.has("sign-up")) return <SignUp />;
  const panel = PANELS[query.get("panel") ?? ""];
  if (panel) {
    if (query.get("panel")?.startsWith("sign-")) return panel;
    runtime.session.adopt({ status: "LOGGED_IN", user: (await (await fetch("/auth/api/me/")).json()) as StapelUser, tokens: { access: "a", refresh: "r" } });
    return panel;
  }
  if (!query.has("contact")) return <AuthPanel mode="light" />;
  const user = (await (await fetch("/auth/api/me/")).json()) as StapelUser;
  runtime.session.adopt({ status: "LOGGED_IN", user, tokens: { access: "a", refresh: "r" } });
  return <AuthenticatorChangePanel channel={query.get("contact") === "phone" ? "phone" : "email"} />;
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
