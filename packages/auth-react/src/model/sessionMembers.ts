/**
 * A host's own `AuthSession` or `AuthApi` object written in plain JS may lack a
 * member its type requires. The package goes on without it and, in a
 * development build, names it once.
 */
import { useSyncExternalStore } from "react";
import { isDevBuild } from "@stapel/core";
import type { AuthSession, AuthSessionState, SessionAccount } from "./session.js";

/** The members found absent and named, per object. */
const absent = new WeakMap<object, Set<string>>();

export function noteMissingMember(owner: object, member: string): void {
  const members = absent.get(owner) ?? new Set<string>();
  if (members.has(member)) return;
  absent.set(owner, members.add(member));
  if (isDevBuild()) console.warn(`@stapel/auth-react: the object in use has no ${member}(); add it.`);
}

type Dismissal = "dismissContactReleased" | "dismissCredentialsRemoved";

/** On a session state: which report of a released contact it carries. */
export const RELEASE_REPORT: unique symbol = Symbol();

/** What tells the report in `state` from another one; `undefined` = none. */
function reportIn(state: AuthSessionState, member: Dismissal): unknown {
  if (member === "dismissCredentialsRemoved") return state.credentialsRemoved;
  if (!state.contactReleased) return undefined;
  // A state the package did not make has no mark: the account stands for it.
  return (state as { readonly [RELEASE_REPORT]?: number })[RELEASE_REPORT] ?? state.user?.id ?? true;
}

/** Per session object, the report that was on screen when a notice was closed here. */
const closed = new WeakMap<AuthSession, Map<Dismissal, unknown>>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function notify(): void {
  for (const listener of listeners) listener();
}

export function dismissNotice(session: AuthSession, member: Dismissal): void {
  if (typeof session[member] === "function") {
    session[member]();
    return;
  }
  noteMissingMember(session, `AuthSession.${member}`);
  const here = closed.get(session) ?? new Map<Dismissal, unknown>();
  closed.set(session, here.set(member, reportIn(session.getState(), member)));
  // A notice seen cleared is a new one when it is set again.
  // A host's `subscribe` may call back before it returns.
  let stop = (): void => undefined;
  stop = session.subscribe(() => {
    if (reportIn(session.getState(), member) !== undefined) return;
    here.delete(member);
    stop();
  });
  notify();
}

/** Whether {@link dismissNotice} closed the report the session holds. */
export function useClosedHere(session: AuthSession, member: Dismissal): boolean {
  const read = (): boolean => {
    const report = closed.get(session)?.get(member);
    return report !== undefined && report === reportIn(session.getState(), member);
  };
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
