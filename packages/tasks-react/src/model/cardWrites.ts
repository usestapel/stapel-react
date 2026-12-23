/**
 * The writes of one card, one request at a time.
 *
 * Both `PATCH` and `assign` answer the whole row, so responses that overtake
 * each other would leave an older row in the cache. TanStack's `scope` cannot
 * do this: it does not defer `onMutate`, and a hook that is re-pointed at
 * another card rewrites the scope of its pending mutation.
 *
 * The ledger also remembers what the server last confirmed, so two refusals in
 * a row do not leave a value it never accepted.
 */
import type { QueryClient } from "@tanstack/react-query";
import type { Task } from "../api/types.js";
import { tasksQueryKeys } from "./queryKeys.js";

type Field = "priority" | "due_at";

/** The fields written to the cache before the server answers. */
export type OptimisticPatch = Partial<Pick<Task, Field>>;

export interface CardWrite {
  readonly patch: OptimisticPatch;
}

interface Ledger {
  tail: Promise<unknown>;
  readonly pending: CardWrite[];
  confirmed: OptimisticPatch;
}

const ledgers = new WeakMap<QueryClient, Map<string, Ledger>>();

function ledgerOf(client: QueryClient, taskId: string): Ledger {
  const cards = ledgers.get(client) ?? new Map<string, Ledger>();
  ledgers.set(client, cards);
  const ledger = cards.get(taskId) ?? {
    tail: Promise.resolve(),
    pending: [],
    confirmed: {},
  };
  cards.set(taskId, ledger);
  return ledger;
}

function overlay(writes: readonly CardWrite[]): OptimisticPatch {
  return Object.assign({}, ...writes.map((write) => write.patch)) as OptimisticPatch;
}

/** Registers a write and puts its optimistic fields into the card cache. */
export async function beginCardWrite(
  client: QueryClient,
  taskId: string,
  patch: OptimisticPatch
): Promise<CardWrite> {
  const key = tasksQueryKeys.task(taskId);
  await client.cancelQueries({ queryKey: key, exact: true });
  const ledger = ledgerOf(client, taskId);
  const write: CardWrite = { patch };
  const row = client.getQueryData<Task>(key);
  if (row !== undefined) {
    const before = Object.fromEntries(
      Object.keys(patch).map((field) => [field, row[field as Field]])
    ) as OptimisticPatch;
    ledger.confirmed = { ...before, ...ledger.confirmed };
    client.setQueryData<Task>(key, { ...row, ...patch });
  }
  ledger.pending.push(write);
  return write;
}

/** Sends after every earlier write of this card has been answered. */
export function sendCardWrite<T>(
  client: QueryClient,
  taskId: string,
  request: () => Promise<T>
): Promise<T> {
  const ledger = ledgerOf(client, taskId);
  const sent = ledger.tail.then(request);
  ledger.tail = sent.catch(() => undefined);
  return sent;
}

function drop(ledger: Ledger, write: CardWrite | undefined): void {
  const at = write === undefined ? -1 : ledger.pending.indexOf(write);
  if (at >= 0) ledger.pending.splice(at, 1);
}

/** The server's row, with the writes still in flight laid back over it. */
export async function acceptCardWrite(
  client: QueryClient,
  taskId: string,
  write: CardWrite | undefined,
  row: Task
): Promise<void> {
  const key = tasksQueryKeys.task(taskId);
  await client.cancelQueries({ queryKey: key, exact: true });
  const ledger = ledgerOf(client, taskId);
  drop(ledger, write);
  ledger.confirmed = {
    priority: row.priority ?? null,
    due_at: row.due_at ?? null,
  };
  client.setQueryData<Task>(key, { ...row, ...overlay(ledger.pending) });
}

/** Rolls back only the fields that still hold what this write put there. */
export function refuseCardWrite(
  client: QueryClient,
  taskId: string,
  write: CardWrite | undefined
): void {
  const ledger = ledgerOf(client, taskId);
  drop(ledger, write);
  if (write === undefined) return;
  const standing = { ...ledger.confirmed, ...overlay(ledger.pending) };
  client.setQueryData<Task>(tasksQueryKeys.task(taskId), (row) => {
    if (row === undefined) return row;
    const back = Object.fromEntries(
      Object.entries(write.patch)
        .filter(
          ([field, value]) => field in standing && row[field as Field] === value
        )
        .map(([field]) => [field, standing[field as Field]])
    ) as OptimisticPatch;
    return { ...row, ...back };
  });
}

/** Forgets the card once nothing is in flight; says whether it is idle, which
 * is when the server can be asked what the card really holds. */
export function settleCardWrite(client: QueryClient, taskId: string): boolean {
  if (ledgerOf(client, taskId).pending.length > 0) return false;
  ledgers.get(client)?.delete(taskId);
  return true;
}
