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

/** A card as one workspace caches it. */
export interface CardRef {
  readonly taskId: string;
  readonly scopeKey: string | null;
}

export interface CardWrite {
  readonly patch: OptimisticPatch;
}

interface Ledger {
  tail: Promise<unknown>;
  readonly pending: CardWrite[];
  confirmed: OptimisticPatch;
}

const ledgers = new WeakMap<QueryClient, Map<string, Ledger>>();

function ledgerKey(card: CardRef): string {
  return JSON.stringify([card.scopeKey, card.taskId]);
}

function cardKey(card: CardRef): readonly unknown[] {
  return tasksQueryKeys.task(card.taskId, card.scopeKey);
}

function ledgerOf(client: QueryClient, card: CardRef): Ledger {
  const cards = ledgers.get(client) ?? new Map<string, Ledger>();
  ledgers.set(client, cards);
  const ledger = cards.get(ledgerKey(card)) ?? {
    tail: Promise.resolve(),
    pending: [],
    confirmed: {},
  };
  cards.set(ledgerKey(card), ledger);
  return ledger;
}

function overlay(writes: readonly CardWrite[]): OptimisticPatch {
  return Object.assign({}, ...writes.map((write) => write.patch)) as OptimisticPatch;
}

/** Registers a write and puts its optimistic fields into the card cache. */
export async function beginCardWrite(
  client: QueryClient,
  card: CardRef,
  patch: OptimisticPatch
): Promise<CardWrite> {
  const key = cardKey(card);
  await client.cancelQueries({ queryKey: key, exact: true });
  const ledger = ledgerOf(client, card);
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
  card: CardRef,
  request: () => Promise<T>
): Promise<T> {
  const ledger = ledgerOf(client, card);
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
  card: CardRef,
  write: CardWrite | undefined,
  row: Task
): Promise<void> {
  const key = cardKey(card);
  await client.cancelQueries({ queryKey: key, exact: true });
  const ledger = ledgerOf(client, card);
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
  card: CardRef,
  write: CardWrite | undefined
): void {
  const ledger = ledgerOf(client, card);
  drop(ledger, write);
  if (write === undefined) return;
  const standing = { ...ledger.confirmed, ...overlay(ledger.pending) };
  client.setQueryData<Task>(cardKey(card), (row) => {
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
export function settleCardWrite(client: QueryClient, card: CardRef): boolean {
  if (ledgerOf(client, card).pending.length > 0) return false;
  ledgers.get(client)?.delete(ledgerKey(card));
  return true;
}
