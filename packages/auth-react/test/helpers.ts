import { createStapelClient } from "@stapel/core";
import type { StapelClient } from "@stapel/core";
import { createAuthApi } from "../src/api/authApi.js";
import type { AuthApi } from "../src/api/authApi.js";
import type { AuthResponse, StapelUser } from "../src/api/types.js";

/** Base the msw handlers mount on (mirrors auth-sa.md's `/auth/api/`). */
export const BASE = "https://auth.stapel.test/auth/api/v1";

export function makeClient(
  overrides: Partial<Parameters<typeof createStapelClient>[0]> = {}
): StapelClient {
  return createStapelClient({ baseUrl: BASE, ...overrides });
}

export function makeApi(client: StapelClient = makeClient()): AuthApi {
  return createAuthApi(client);
}

const method = (id: string, order: number, enabled: boolean, placement = "main"): object => ({
  id, enabled, placement, order, interaction: placement === "main" ? "inline" : "modal", icon_svg: "", can_login: enabled, can_register: enabled,
});

/** A capabilities document with the passkey, SSO and TOTP doors set as given
 *  (TOTP on unless stated) — the shape stapel-auth 0.55.0's
 *  `AuthCapabilitiesService` emits. */
export function capabilitiesDoc(doors: {
  passkey: boolean;
  sso: boolean;
  totp?: boolean;
  /** The `password` object servers that report it send; omitted = not reported. */
  password?: { management: boolean; reset: boolean };
  /** The `admin` object (stapel-auth ≥0.55.1); omitted = not reported. */
  admin?: { api: boolean; service_api_keys: boolean };
  /** Sign-in axes behind the contact and QR doors; defaults: email on, phone and QR off. */
  email?: boolean;
  phone?: boolean;
  qr?: boolean;
  /** The delayed contact change axis; omitted = not reported. */
  delayedContactChange?: boolean;
  /** Whether the code calls read `for_current_account`; omitted = not reported. */
  currentAccountProof?: boolean;
}): unknown {
  return {
    ...(doors.delayedContactChange !== undefined
      ? { contact_change: { delayed: doors.delayedContactChange } }
      : {}),
    ...(doors.currentAccountProof !== undefined
      ? { contact_proof: { current_account: doors.currentAccountProof } }
      : {}),
    ...(doors.password !== undefined ? { password: doors.password } : {}),
    ...(doors.admin !== undefined ? { admin: doors.admin } : {}),
    registration: {
      phone: doors.phone ?? false,
      email: doors.email ?? true,
      password: false,
      oauth: [],
      sso: doors.sso,
      anonymous: false,
    },
    login: {
      phone: doors.phone ?? false,
      email: doors.email ?? true,
      password: false,
      oauth: [],
      sso: doors.sso,
      qr: doors.qr ?? false,
      passkey: doors.passkey,
      magic_link: false,
    },
    mfa: { totp: doors.totp ?? true, passkey: doors.passkey },
    methods: [
      method("email", 0, doors.email ?? true),
      method("phone", 1, doors.phone ?? false),
      method("passkey", 2, doors.passkey, "bottom"),
    ],
  };
}

/** A full generated `User` — the schema requires the whole server projection. */
export function testUser(overrides: Partial<StapelUser> = {}): StapelUser {
  return {
    id: "u_1",
    username: "ada",
    email: "a@b.com",
    phone: null,
    auth_type: "email",
    is_email_verified: true,
    is_phone_verified: false,
    is_anonymous: false,
    is_staff: false,
    is_superuser: false,
    oauth_provider: null,
    created_at: "2026-01-01T00:00:00Z",
    last_login: null,
    ...overrides,
  };
}

/** A canonical AuthResponse the msw handlers return on success. */
export function authResponse(
  status: AuthResponse["status"] = "LOGGED_IN"
): AuthResponse {
  return {
    status,
    user: testUser(),
    tokens: { access: "acc_1", refresh: "ref_1" },
  };
}
