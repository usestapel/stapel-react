import { createFlowMachine } from "@stapel/core";
import type { Analytics, FlowMachine } from "@stapel/core";
import { toFlowError } from "./errors.js";
import type { FlowError } from "./errors.js";
import { sameCode, sentCode } from "./codeLength.js";
import type { SentCode } from "./codeLength.js";

/** The answers the flow acts on; every other one is shown and may be retried. */
const CODE = {
  expired: "error.400.code_expired",
  blocked: "error.422.blocked",
  rateLimited: "error.429.rate_limit",
} as const;

/** A wait before the next code may be sent. A new object is a new wait. */
export interface ContactCodeWait {
  /** Seconds the server named; `undefined` = its usual resend pause. */
  readonly seconds: number | undefined;
  /** Named by a refusal: it outlives a change of the value. */
  readonly refused: boolean;
}

/** A code goes to a value, then the value and the code are submitted together. */
export type ContactCodeState =
  | {
      readonly step: "idle";
      /** The value to start from: kept when it, or the send, was refused. */
      readonly value: string;
      readonly error: FlowError | undefined;
      readonly wait: ContactCodeWait | undefined;
    }
  | (SentCode & {
      readonly step: "requestingCode";
      readonly value: string;
      /** Codes sent to this value so far; above 0 this is a resend. */
      readonly sent: number;
      readonly wait: ContactCodeWait | undefined;
    })
  | (SentCode & {
      readonly step: "codeSent";
      readonly value: string;
      readonly sent: number;
      readonly error: FlowError | undefined;
      readonly wait: ContactCodeWait | undefined;
      /** `false`: the code is spent, only a new one helps. */
      readonly codeUsable: boolean;
      /** The wait holds back the submit too, not only the resend. */
      readonly submitWaits: boolean;
    })
  | (SentCode & {
      readonly step: "verifying";
      readonly value: string;
      readonly sent: number;
      readonly wait: ContactCodeWait | undefined;
    });

export interface ContactCodeFlow<S extends { readonly step: string }> {
  readonly machine: FlowMachine<S>;
  /** Send a code to the value, passed on as given. Only from `idle`. */
  requestCode(value: string): Promise<void>;
  /** Send another code to the same value. Only from `codeSent`. */
  resend(): Promise<void>;
  /** Submit the value with its code. Only from `codeSent`. */
  submitCode(code: string): Promise<void>;
  /** Back to the value, which stays filled in. */
  restart(): void;
}

/** `Final` is what the flow ends in; `restart` leaves only one with a `value`. */
interface ContactCodeFlowDeps<Final, Result> {
  readonly id: string;
  readonly analytics: Analytics | null | undefined;
  send(value: string): Promise<unknown>;
  submit(value: string, code: string): Promise<Result>;
  done(value: string, result: Result): Final;
  /** The final state this refusal ends the flow in; `null` = go on. */
  stopped(cause: unknown): Final | null;
  /** The value itself was turned down, so another one has to be entered. */
  refusesValue(error: FlowError): boolean;
}

function refusalWait(error: FlowError): ContactCodeWait {
  const seconds = error.params["retry_after"];
  return {
    seconds: typeof seconds === "number" && seconds > 0 ? Math.ceil(seconds) : undefined,
    refused: true,
  };
}

export function createContactCodeFlow<
  Final extends { readonly step: string; readonly value?: string },
  Result,
>(
  deps: ContactCodeFlowDeps<Final, Result>
): ContactCodeFlow<ContactCodeState | Final> {
  type State = ContactCodeState | Final;
  const machine = createFlowMachine<State>({
    id: deps.id,
    initial: { step: "idle", value: "", error: undefined, wait: undefined },
    analytics: deps.analytics ?? null,
  });
  // `Final` is open, so its `step` does not narrow the union by itself.
  const at = <Step extends ContactCodeState["step"]>(
    step: Step
  ): Extract<ContactCodeState, { step: Step }> | null => {
    const state = machine.getState();
    return state.step === step ? (state as Extract<ContactCodeState, { step: Step }>) : null;
  };

  async function send(
    value: string,
    from: Extract<ContactCodeState, { step: "codeSent" }> | null
  ): Promise<void> {
    const sent = from?.sent ?? 0;
    await machine.run(
      { step: "requestingCode", value, sent, wait: from?.wait, ...sameCode(from ?? {}) },
      () => deps.send(value),
      {
        resolve: (answer): State => ({
          step: "codeSent",
          value,
          ...sentCode(answer),
          sent: sent + 1,
          error: undefined,
          wait: { seconds: undefined, refused: false },
          codeUsable: true,
          submitWaits: false,
        }),
        reject: (cause): State => {
          const stopped = deps.stopped(cause);
          if (stopped) return stopped;
          const error = toFlowError(cause);
          const blocked = error.code === CODE.blocked;
          const wait =
            blocked || error.code === CODE.rateLimited ? refusalWait(error) : undefined;
          if (from === null || deps.refusesValue(error)) {
            return { step: "idle", value, error, wait };
          }
          return {
            ...from,
            error,
            wait: wait ?? from.wait,
            codeUsable: from.codeUsable && !blocked,
          };
        },
      }
    );
  }

  return {
    machine,
    requestCode: async (value) => {
      if (at("idle")) await send(value, null);
    },
    resend: async () => {
      const s = at("codeSent");
      if (s) await send(s.value, s);
    },
    submitCode: async (code) => {
      const s = at("codeSent");
      if (!s?.codeUsable) return;
      const { value, sent, wait } = s;
      await machine.run(
        { step: "verifying", value, sent, wait, ...sameCode(s) },
        () => deps.submit(value, code),
        {
          resolve: (result): State => deps.done(value, result),
          reject: (cause): State => {
            const stopped = deps.stopped(cause);
            if (stopped) return stopped;
            const error = toFlowError(cause);
            // The code may be spent by now, so a new value starts with a new one.
            if (deps.refusesValue(error)) {
              return { step: "idle", value, error, wait: undefined };
            }
            const blocked = error.code === CODE.blocked;
            const limited = error.code === CODE.rateLimited;
            return {
              step: "codeSent",
              value,
              ...sameCode(s),
              sent,
              error,
              wait: blocked || limited ? refusalWait(error) : wait,
              codeUsable: !blocked && error.code !== CODE.expired,
              submitWaits: limited,
            };
          },
        }
      );
    },
    restart: () => {
      const s: { value?: string; wait?: ContactCodeWait | undefined } = machine.getState();
      if (s.value === undefined) return;
      const wait = s.wait?.refused ? s.wait : undefined;
      machine.to({ step: "idle", value: s.value, error: undefined, wait });
    },
  };
}
