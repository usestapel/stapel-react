import { createContext } from "react";
import type { Context } from "react";

/** True while a card from a URL is not yet known to be on the board on screen:
 * `useTask` leaves its comments and checklist unrequested. */
export const HoldThreadsContext: Context<boolean> = createContext(false);
