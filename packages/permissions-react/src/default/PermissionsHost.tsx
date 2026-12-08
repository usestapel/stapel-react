import type { ReactElement, ReactNode } from "react";
import { usePermissionPrompt } from "../react/context.js";
import { PermissionPromptDialog } from "./PermissionPromptDialog.js";
import type { DialogSurface } from "@stapel/tokens-antd/skin";

/** Props of {@link PermissionsHost}. */
export interface PermissionsHostProps {
  /** Glyphs by icon id, over the defaults. */
  readonly icons?: Readonly<Record<string, ReactNode>>;
  /** Force a surface (tests, stories). Default: sheet on a phone, modal otherwise. */
  readonly surface?: DialogSurface;
}

/**
 * Draws the prompt the controller has due. Mount it once near the app root,
 * inside the theme: while it is mounted, a request can show its own prompts
 * (without it, opportunistic prompts are suppressed and essential ones go
 * straight to the browser).
 */
export function PermissionsHost(props: PermissionsHostProps): ReactElement | null {
  const prompt = usePermissionPrompt();
  if (prompt === null) return null;
  return (
    <PermissionPromptDialog
      key={`${prompt.scenario.id}:${prompt.step}`}
      scenario={prompt.scenario}
      step={prompt.step}
      onChoice={(choice) => {
        prompt.answer(choice);
      }}
      {...(props.icons !== undefined ? { icons: props.icons } : {})}
      {...(props.surface !== undefined ? { surface: props.surface } : {})}
    />
  );
}
