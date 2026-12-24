/**
 * A host's own `AuthSession` or `AuthApi` object written in plain JS may lack a
 * member its type requires. The package goes on without it and, in a
 * development build, names it once.
 */
import { useSyncExternalStore } from "react";
import { isDevBuild } from "@stapel/core";
import type { AuthSession, SessionAccount } from "./session.js";

/** The members found absent, per object. A dismissal found absent is a notice closed here. */
const absent = new WeakMap<object, Set<string>>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function noteMissingMember(owner: object, member: string): void {
  const members = absent.get(owner) ?? new Set<string>();
  if (members.has(member)) return;
  absent.set(owner, members.add(member));
  if (isDevBuild()) console.warn(`@stapel/auth-react: the object in use has no ${member}(); add it.`);
  for (const listener of listeners) listener();
}

type Dismissal = "dismissContactReleased" | "dismissCredentialsRemoved";

export function dismissNotice(session: AuthSession, member: Dismissal): void {
  if (typeof session[member] === "function") session[member]();
  else noteMissingMember(session, `AuthSession.${member}`);
}

/** Whether {@link dismissNotice} closed this notice itself. */
export function useClosedHere(session: AuthSession, member: Dismissal): boolean {
  const read = (): boolean => absent.get(session)?.has(`AuthSession.${member}`) === true;
  return useSyncExternalStore(subscribe, read, read);
}

/** `session.getAccount()`; without it, what the state says. */
export function sessionAccount(session: AuthSession): SessionAccount {
  if (typeof session.getAccount === "function") return session.getAccount();
  noteMissingMember(session, "AuthSession.getAccount");
  const { user } = session.getState();
  if (user === null) return "none";
  return user.is_anonymous ? "guest" : "member";
}
