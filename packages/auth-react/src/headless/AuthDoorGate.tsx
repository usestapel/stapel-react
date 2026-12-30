/**
 * `<AuthDoorGate door>` — mounts its children only when the server offers the
 * door (see `../model/doors.ts` for the rules). Children are not mounted while
 * the answer is pending or the door is closed, so their requests are never
 * sent to a route the server does not have.
 */
import type { ReactElement, ReactNode } from "react";
import { useAuthDoor } from "../model/doors.js";
import type { AuthDoor } from "../model/doors.js";

export interface AuthDoorGateProps {
  readonly door: AuthDoor;
  readonly children: ReactNode;
  /** Rendered when the server says the door is closed. Default: nothing. */
  readonly closed?: ReactNode;
  /** Rendered until the server has answered. Default: nothing. */
  readonly pending?: ReactNode;
}

export function AuthDoorGate(props: AuthDoorGateProps): ReactElement | null {
  const state = useAuthDoor(props.door);
  if (state === "open") return <>{props.children}</>;
  if (state === "closed" && props.closed !== undefined) return <>{props.closed}</>;
  if (state === "pending" && props.pending !== undefined) return <>{props.pending}</>;
  return null;
}
