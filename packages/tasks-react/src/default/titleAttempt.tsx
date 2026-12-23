/**
 * "Give the card a title first" (or another empty-field sentence) as
 * validation: said after an attempt to submit nothing, gone once the person
 * types.
 */
import { useId, useState } from "react";
import type { ReactElement } from "react";
import { Typography } from "antd";
import { actionAvailable, useT } from "@stapel/core";
import type { ActionAvailability } from "@stapel/core";
import { TASKS_I18N_KEYS } from "../i18n/keys.js";

export function useTitleAttempt(
  title: string,
  gate: ActionAvailability,
  messageKey: string = TASKS_I18N_KEYS.gateTitleRequired
): {
  /** `gate`, except that the empty field alone leaves the button pressable. */
  readonly gate: ActionAvailability;
  /** `true` when there is something to add; otherwise the hint appears. */
  readonly attempt: () => boolean;
  readonly typed: () => void;
  readonly inputProps: {
    status?: "error";
    "aria-invalid"?: true;
    "aria-describedby"?: string;
  };
  readonly hint: ReactElement | null;
} {
  const t = useT();
  const id = useId();
  const [tried, setTried] = useState(false);
  const empty = title.trim() === "";
  // Every other refusal (archived, not loaded, no column) stands as it is.
  const open =
    !gate.available && gate.block.code === messageKey ? actionAvailable() : gate;
  const shown = tried && empty && open.available;
  return {
    gate: open,
    attempt: () => {
      setTried(empty);
      return !empty;
    },
    typed: () => {
      setTried(false);
    },
    inputProps: shown
      ? { status: "error", "aria-invalid": true, "aria-describedby": id }
      : {},
    hint: shown ? (
      <Typography.Text type="danger" id={id} role="alert">
        {t(messageKey)}
      </Typography.Text>
    ) : null,
  };
}
