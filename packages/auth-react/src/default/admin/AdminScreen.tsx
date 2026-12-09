/**
 * The frame every operator-console screen renders inside. Internal — it is
 * NOT exported from `./index.ts`, because it is a layout, not a product
 * surface: a host mounts one of the five named screens, never this.
 *
 * `surface="base"` because each of these IS a page (the shell routes to it
 * under `admin.root`), unlike the security widgets, which are cards inside
 * someone else's page and paint nothing of their own.
 */
import { useEffect, useState } from "react";
import type { CSSProperties, ReactElement, ReactNode } from "react";
import { Flex, Skeleton, Typography } from "antd";
import { EmptyState, SkinTheme } from "@stapel/tokens-antd/skin";
import { spacing } from "@stapel/tokens";
import { useT } from "@stapel/core";
import { useAuthDoor } from "../../model/doors.js";
import type { AuthDoor } from "../../model/doors.js";
import { AUTH_I18N_KEYS } from "../../i18n/keys.js";

/** Element-relative page padding — never a viewport measurement. */
const PAGE_STYLE: CSSProperties = {
  minHeight: "100%",
  padding: spacing[4],
  boxSizing: "border-box",
};

/** The readable column. `rem`, so it tracks the reader's own text size. */
const COLUMN_STYLE: CSSProperties = {
  width: "100%",
  maxWidth: "56rem",
  margin: "0 auto",
};

export interface AdminScreenProps {
  readonly title: string;
  readonly subtitle: string;
  /** The page's primary action, beside the title on a wide screen and under
   *  it on a narrow one — the row wraps, it does not overflow. */
  readonly action?: ReactNode;
  readonly children: ReactNode;
  readonly testId: string;
}

export function AdminScreen(props: AdminScreenProps): ReactElement {
  return (
    <SkinTheme surface="base" style={PAGE_STYLE} data-testid={`${props.testId}-page`}>
      <Flex vertical gap="large" style={COLUMN_STYLE} data-testid={props.testId}>
        <Flex
          justify="space-between"
          align="flex-start"
          gap="middle"
          wrap
          style={{ width: "100%" }}
        >
          <div style={{ minWidth: 0 }}>
            <Typography.Title level={2} style={{ margin: 0 }}>
              {props.title}
            </Typography.Title>
            <Typography.Text type="secondary">{props.subtitle}</Typography.Text>
          </div>
          {props.action}
        </Flex>
        {props.children}
      </Flex>
    </SkinTheme>
  );
}

export interface AdminDoorProps extends Omit<AdminScreenProps, "action"> {
  readonly door: AuthDoor;
}

/**
 * How long a console screen waits for the capabilities answer before it opens
 * as if the read had failed. The core client has no request timeout, so a read
 * that hangs without an error would otherwise keep the screen empty forever.
 */
export const ADMIN_DOOR_WAIT_MS = 4000;

/**
 * A console screen behind its server door (`../../model/doors.ts`): `children`
 * when the door is open (or the capabilities cannot say), the screen's frame
 * with "off on this server" when they say it is closed. While the answer is
 * pending the frame renders with a skeleton and nothing is requested; after
 * `ADMIN_DOOR_WAIT_MS` without an answer the screen opens (unmeasured is not
 * off). An answer that arrives later still wins.
 */
export function AdminDoor(props: AdminDoorProps): ReactElement {
  const t = useT();
  const state = useAuthDoor(props.door);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (state !== "pending") return undefined;
    const timer = setTimeout(() => setWaited(true), ADMIN_DOOR_WAIT_MS);
    return () => clearTimeout(timer);
  }, [state]);
  if (state === "open" || (state === "pending" && waited)) return <>{props.children}</>;
  return (
    <AdminScreen testId={props.testId} title={props.title} subtitle={props.subtitle}>
      {state === "closed" ? (
        <EmptyState title={t(AUTH_I18N_KEYS.adminOff)} testId={`${props.testId}-door-closed`} />
      ) : (
        <div role="status" aria-busy="true" data-testid={`${props.testId}-door-pending`}>
          <Skeleton active />
        </div>
      )}
    </AdminScreen>
  );
}
