/** Said before the server looks at what the request carries: the session is what it refuses. */
const OF_THE_SESSION: readonly string[] = [
  "error.401.unauthorized",
  "error.401.sign_in_required",
  "error.401.qr_auth_required",
];

/** The answer to what was sent: a renewed session changes nothing about it. */
const OF_WHAT_WAS_SENT: readonly string[] = [
  "error.401.invalid_credentials",
  "error.401.refresh_invalid",
  "error.401.refresh_not_provided",
  "error.401.refresh_revoked",
  "error.401.share_passcode_required",
  "error.401.gdpr.closure_token_invalid",
  "error.401.gdpr.closure_token_expired",
];

/**
 * Does a 401 with this code stand, without a refresh and a repeat? A code of
 * neither list, or none, stands only for a request that `checksProof`: whether
 * the server has counted an attempt is not known then.
 */
export function isFinalRefusal(code: string, checksProof: boolean): boolean {
  return OF_WHAT_WAS_SENT.includes(code) || (checksProof && !OF_THE_SESSION.includes(code));
}
