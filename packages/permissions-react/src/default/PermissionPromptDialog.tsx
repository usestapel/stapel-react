/**
 * The rationale surface: OUR explanation before the browser's one-line,
 * one-attempt prompt. A bottom sheet on a phone, a centred modal otherwise —
 * it is a `SkinDialog`, so that is the skin's verdict, not this file's, and a
 * host that registered its own Dialog/Button in `SkinProvider` gets them here.
 *
 * Anatomy (the Kotlin layer's `PermissionPromptDialog`, part for part): the
 * kind's icon as the hero, the title as the dialog's heading (centred), the
 * rationale as the body, two buttons — stacked full width on a sheet with the
 * main one on top, a row at the end of a modal with the main one last.
 *
 * The main button's click IS the user gesture the browser needs: it calls
 * `onChoice("primary")` synchronously, and the controller starts the browser
 * request inside that call.
 */
import type { ReactElement, ReactNode } from "react";
import { Flex, Typography } from "antd";
import { cssVar, fontSize, radii, spacing } from "@stapel/tokens";
import { SkinButton, SkinDialog, useDialogSurface } from "@stapel/tokens-antd/skin";
import type { DialogSurface } from "@stapel/tokens-antd/skin";
import type { PromptChoice } from "../model/controller.js";
import type { PermissionScenario, PromptStep } from "../model/scenario.js";
import { PERMISSIONS_I18N_KEYS } from "../i18n/keys.js";
import { usePermissionsT, usePromptCopy } from "../react/copy.js";
import { PERMISSION_FALLBACK_ICON, PERMISSION_ICONS } from "./icons.js";

/** Test ids of the prompt's parts — fixed, so a host's test finds them. */
export const PERMISSION_PROMPT_TESTIDS: {
  readonly prompt: "stapel-permissions-prompt";
  readonly primary: "stapel-permissions-primary";
  readonly secondary: "stapel-permissions-secondary";
  readonly icon: "stapel-permissions-icon";
} = {
  prompt: "stapel-permissions-prompt",
  primary: "stapel-permissions-primary",
  secondary: "stapel-permissions-secondary",
  icon: "stapel-permissions-icon",
};

/** Modal width on tablet/desktop: a heading, a paragraph, two buttons. */
const MODAL_WIDTH = 420;

/** Props of {@link PermissionPromptDialog}. */
export interface PermissionPromptDialogProps {
  /** Whose copy and icon. */
  readonly scenario: PermissionScenario;
  /** Which step. */
  readonly step: PromptStep;
  /** The person's choice; `dismiss` for the grab handle, Esc, the close button and the mask. */
  readonly onChoice: (choice: PromptChoice) => void;
  /** Glyphs by icon id, over the defaults. */
  readonly icons?: Readonly<Record<string, ReactNode>>;
  /** Force a surface (tests, stories). Default: the viewport's verdict. */
  readonly surface?: DialogSurface;
  /** Default true. */
  readonly open?: boolean;
}

/** The stateless prompt (stories, custom hosts). `PermissionsHost` renders it for the controller's prompt. */
export function PermissionPromptDialog(props: PermissionPromptDialogProps): ReactElement {
  const t = usePermissionsT();
  const copy = usePromptCopy(props.scenario, props.step);
  const auto = useDialogSurface();
  const surface = props.surface ?? auto;
  const sheet = surface === "sheet";
  const destructive = props.step === "denied_destructive";
  const icon = props.icons?.[props.scenario.icon] ?? PERMISSION_ICONS[props.scenario.icon] ?? PERMISSION_FALLBACK_ICON;
  const dismissLabel = t(PERMISSIONS_I18N_KEYS.dismiss) ?? PERMISSIONS_I18N_KEYS.dismiss;
  const { onChoice } = props;

  const primary = (
    <SkinButton
      type="primary"
      block={sheet}
      onClick={() => {
        onChoice("primary");
      }}
      data-testid={PERMISSION_PROMPT_TESTIDS.primary}
      data-analytics="none"
      data-analytics-reason="passthrough — the browser's own prompt is the event; the host tracks the outcome"
    >
      {copy.primary}
    </SkinButton>
  );
  const secondary = (
    <SkinButton
      type={destructive ? "text" : "default"}
      block={sheet}
      onClick={() => {
        onChoice("secondary");
      }}
      data-testid={PERMISSION_PROMPT_TESTIDS.secondary}
      data-analytics="none"
      data-analytics-reason="local-ui-dismiss-permission-prompt"
    >
      {copy.secondary}
    </SkinButton>
  );

  return (
    <SkinDialog
      open={props.open ?? true}
      onClose={() => {
        onChoice("dismiss");
      }}
      dismissLabel={dismissLabel}
      surface={surface}
      width={MODAL_WIDTH}
      ariaLabel={copy.title}
      data-testid={PERMISSION_PROMPT_TESTIDS.prompt}
      footer={
        sheet ? (
          <Flex vertical gap={spacing[2]}>
            {primary}
            {secondary}
          </Flex>
        ) : (
          <Flex justify="flex-end" gap={spacing[2]}>
            {secondary}
            {primary}
          </Flex>
        )
      }
    >
      <Flex
        vertical
        align="center"
        gap={spacing[3]}
        data-stapel-permission-step={props.step}
        data-stapel-permission-kind={props.scenario.kind}
      >
        <span
          data-testid={PERMISSION_PROMPT_TESTIDS.icon}
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            width: spacing[7],
            height: spacing[7],
            borderRadius: radii.full,
            background: cssVar("brand-subtle"),
            color: cssVar("brand"),
            fontSize: fontSize.xl.fontSize,
          }}
        >
          {icon}
        </span>
        <Typography.Title level={4} style={{ margin: 0, textAlign: "center" }}>
          {copy.title}
        </Typography.Title>
        <Typography.Paragraph type="secondary" style={{ margin: 0, textAlign: "center" }}>
          {copy.rationale}
        </Typography.Paragraph>
      </Flex>
    </SkinDialog>
  );
}
