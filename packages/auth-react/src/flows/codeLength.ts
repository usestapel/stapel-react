/** The longest code the server can store. */
const LONGEST = 8;

/** `value` as a number of digits a code can have, else `undefined`. */
export function asCodeLength(value: unknown): number | undefined {
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= LONGEST
    ? (value as number)
    : undefined;
}

/** What a flow state says about the code on its way. */
export interface SentCode {
  /**
   * Digits in this code, as the answer that sent it said; absent where the
   * server does not say (before stapel-auth 0.59). The capabilities have the
   * length then: `useCodeLength` takes one or the other.
   */
  readonly codeLength?: number;
}

/** {@link SentCode} from the answer to any request for a code. */
export function sentCode(answer: unknown): SentCode {
  const codeLength =
    typeof answer === "object" && answer !== null
      ? asCodeLength((answer as { code_length?: unknown }).code_length)
      : undefined;
  return codeLength === undefined ? {} : { codeLength };
}

/** The same fact carried from one state of a flow to the next. */
export const sameCode = ({ codeLength }: SentCode): SentCode =>
  codeLength === undefined ? {} : { codeLength };
