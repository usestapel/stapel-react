/**
 * The server-state layer: one hook per read, one per write, no UI decisions.
 *
 * ── One read for the board, not a drain ────────────────────────────────────
 *
 * The spec this pair was built from predates stapel-tasks 0.3.0 and told the
 * client to drain `GET boards/{id}/tasks` page by page and re-sort by
 * `position` — because the only card read was a `-created_at` FEED and there
 * was no whole-board endpoint to read instead. 0.3.0 shipped
 * `GET boards/{id}/cards`: columns in order, cards grouped by column key and
 * position-sorted, un-paginated, with `truncated` when the server's cap cut the
 * answer short. That is one request instead of N, one sort authority instead of
 * two, and — because `services.board_cards()` also backs the comm transport —
 * the same board answered the same way over both.
 *
 * ── Invalidation ──────────────────────────────────────────────────────────
 *
 * Every card write touches the BOARD, not only the card: creating, moving,
 * archiving and assigning all change what a column contains. So the card
 * mutations invalidate the `cards` prefix for the board as well as the
 * `task(id)` key, and never just the key they wrote through — which is how a
 * moved card stays in its old column until a reload.
 */
import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type {
  QueryClient,
  UseMutationResult,
  UseQueryResult,
} from "@tanstack/react-query";
import {
  loadStateFromQuery,
  useActiveSessionReady,
} from "@stapel/core";
import type { LoadState, StapelApiError } from "@stapel/core";
import type { ChecklistState } from "../api/enums.js";
import type { BoardCardsFilters } from "../api/tasksApi.js";
import type {
  ArchivedResponse,
  Board,
  BoardCards,
  BoardCreateBody,
  BoardUpdateBody,
  BoardVocabulary,
  ChecklistItem,
  Column,
  ColumnCreateBody,
  Comment,
  MoveResponse,
  Task,
  TaskCreateBody,
  TaskUpdateBody,
} from "../api/types.js";
import {
  acceptCardWrite,
  beginCardWrite,
  refuseCardWrite,
  sendCardWrite,
  settleCardWrite,
} from "./cardWrites.js";
import type { CardRef, CardWrite } from "./cardWrites.js";
import { deadlineSignal } from "../api/writeDeadline.js";
import { useTasksApi, useTasksRuntime } from "./context.js";
import { canonicalId } from "./format.js";
import { runtimeOf } from "./write.js";
import type { Write } from "./write.js";
import { tasksQueryKeys } from "./queryKeys.js";

/** The vocabulary read changes only when a deployment reconfigures itself. */
const VOCABULARY_STALE_MS = 5 * 60_000;

// ── reads ───────────────────────────────────────────────────────────────────

/** Boards in scope. */
export function useBoardsQuery(): UseQueryResult<
  readonly Board[],
  StapelApiError
> {
  const { api, scopeKey } = useTasksRuntime();
  const sessionReady = useActiveSessionReady();
  return useQuery<readonly Board[], StapelApiError>({
    queryKey: tasksQueryKeys.boardsIn(scopeKey),
    queryFn: ({ signal }) => api.boards({ signal }),
    enabled: sessionReady,
  });
}

/** Presets, categories, checklist states and the configured priority scale. */
export function useVocabularyQuery(): UseQueryResult<
  BoardVocabulary,
  StapelApiError
> {
  const api = useTasksApi();
  const sessionReady = useActiveSessionReady();
  return useQuery<BoardVocabulary, StapelApiError>({
    queryKey: tasksQueryKeys.presets,
    queryFn: ({ signal }) => api.presets({ signal }),
    staleTime: VOCABULARY_STALE_MS,
    enabled: sessionReady,
  });
}

export function useBoardQuery(
  boardId: string | undefined
): UseQueryResult<Board, StapelApiError> {
  const { api, scopeKey } = useTasksRuntime();
  const sessionReady = useActiveSessionReady();
  return useQuery<Board, StapelApiError>({
    queryKey: tasksQueryKeys.board(canonicalId(boardId ?? ""), scopeKey),
    queryFn: ({ signal }) => api.board(boardId ?? "", { signal }),
    enabled: sessionReady && boardId !== undefined && boardId !== "",
  });
}

/** The board-shaped card read — the kanban screen's only card request. */
export function useBoardCardsQuery(
  boardId: string | undefined,
  filters?: BoardCardsFilters
): UseQueryResult<BoardCards, StapelApiError> {
  const { api, scopeKey } = useTasksRuntime();
  const sessionReady = useActiveSessionReady();
  return useQuery<BoardCards, StapelApiError>({
    queryKey: tasksQueryKeys.cards(canonicalId(boardId ?? ""), filters, scopeKey),
    queryFn: ({ signal }) => api.boardCards(boardId ?? "", filters, { signal }),
    enabled: sessionReady && boardId !== undefined && boardId !== "",
  });
}

export function useTaskQuery(
  taskId: string | undefined
): UseQueryResult<Task, StapelApiError> {
  const { api, scopeKey } = useTasksRuntime();
  const sessionReady = useActiveSessionReady();
  return useQuery<Task, StapelApiError>({
    queryKey: tasksQueryKeys.task(taskId ?? "", scopeKey),
    queryFn: ({ signal }) => api.task(taskId ?? "", { signal }),
    enabled: sessionReady && taskId !== undefined && taskId !== "",
  });
}

export function useCommentsQuery(
  taskId: string | undefined
): UseQueryResult<readonly Comment[], StapelApiError> {
  const { api, scopeKey } = useTasksRuntime();
  const sessionReady = useActiveSessionReady();
  return useQuery<readonly Comment[], StapelApiError>({
    queryKey: tasksQueryKeys.comments(taskId ?? "", scopeKey),
    queryFn: ({ signal }) => api.comments(taskId ?? "", { signal }),
    enabled: sessionReady && taskId !== undefined && taskId !== "",
  });
}

export function useChecklistQuery(
  taskId: string | undefined
): UseQueryResult<readonly ChecklistItem[], StapelApiError> {
  const { api, scopeKey } = useTasksRuntime();
  const sessionReady = useActiveSessionReady();
  return useQuery<readonly ChecklistItem[], StapelApiError>({
    queryKey: tasksQueryKeys.checklist(taskId ?? "", scopeKey),
    queryFn: ({ signal }) => api.checklist(taskId ?? "", { signal }),
    enabled: sessionReady && taskId !== undefined && taskId !== "",
  });
}

/** `LoadState` twin of a query — what every headless bag hands a skin. */
export function loadOf<T>(query: UseQueryResult<T, StapelApiError>): LoadState<T> {
  return loadStateFromQuery(query);
}

// ── writes ──────────────────────────────────────────────────────────────────
//
// Every mutation takes a `Write` (`write.ts`) and reads its client, scope and
// ids from it, never from the hook that happens to be rendered.

function cardOf(write: Write<{ readonly taskId: string }>): CardRef {
  return {
    taskId: write.input.taskId,
    scopeKey: runtimeOf(write).scopeKey,
  };
}

function invalidateBoards(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: tasksQueryKeys.boards });
}

/** Every read that describes a board's contents. Card writes hit all of it. */
function invalidateBoard(client: QueryClient, rawId: string): void {
  const boardId = canonicalId(rawId);
  void client.invalidateQueries({ queryKey: tasksQueryKeys.board(boardId) });
  void client.invalidateQueries({ queryKey: tasksQueryKeys.cardsPrefix(boardId) });
  void client.invalidateQueries({ queryKey: tasksQueryKeys.columns(boardId) });
}

export function useCreateBoard(): UseMutationResult<
  Board,
  StapelApiError,
  Write<BoardCreateBody>
> {
  const client = useQueryClient();
  return useMutation<Board, StapelApiError, Write<BoardCreateBody>>({
    mutationFn: (write) => {
      const { api } = runtimeOf(write);
      return api.createBoard(write.input);
    },
    onSuccess: () => {
      invalidateBoards(client);
    },
  });
}

export interface UpdateBoardVariables {
  readonly boardId: string;
  readonly body: BoardUpdateBody;
}

export function useUpdateBoard(): UseMutationResult<
  Board,
  StapelApiError,
  Write<UpdateBoardVariables>
> {
  const client = useQueryClient();
  return useMutation<Board, StapelApiError, Write<UpdateBoardVariables>>({
    mutationFn: (write) => {
      const { api } = runtimeOf(write);
      return api.updateBoard(write.input.boardId, write.input.body);
    },
    onSuccess: (_board, { input }) => {
      invalidateBoards(client);
      invalidateBoard(client, input.boardId);
    },
  });
}

export function useArchiveBoard(): UseMutationResult<
  ArchivedResponse,
  StapelApiError,
  Write<string>
> {
  const client = useQueryClient();
  return useMutation<ArchivedResponse, StapelApiError, Write<string>>({
    mutationFn: (write) => {
      const { api } = runtimeOf(write);
      return api.archiveBoard(write.input);
    },
    onSuccess: () => {
      invalidateBoards(client);
    },
  });
}

export interface AddColumnVariables {
  readonly boardId: string;
  readonly body: ColumnCreateBody;
}

export function useAddColumn(): UseMutationResult<
  Column,
  StapelApiError,
  Write<AddColumnVariables>
> {
  const client = useQueryClient();
  return useMutation<Column, StapelApiError, Write<AddColumnVariables>>({
    mutationFn: (write) => {
      const { api } = runtimeOf(write);
      return api.addColumn(write.input.boardId, write.input.body);
    },
    onSuccess: (_column, { input }) => {
      invalidateBoard(client, input.boardId);
      invalidateBoards(client);
    },
  });
}

export interface ReorderColumnsVariables {
  readonly boardId: string;
  readonly keys: readonly string[];
}

export function useReorderColumns(): UseMutationResult<
  readonly Column[],
  StapelApiError,
  Write<ReorderColumnsVariables>
> {
  const client = useQueryClient();
  return useMutation<
    readonly Column[],
    StapelApiError,
    Write<ReorderColumnsVariables>
  >({
    mutationFn: (write) => {
      const { api } = runtimeOf(write);
      return api.reorderColumns(write.input.boardId, write.input.keys);
    },
    onSuccess: (_columns, { input }) => {
      invalidateBoard(client, input.boardId);
      invalidateBoards(client);
    },
  });
}

export interface CreateTaskVariables {
  readonly boardId: string;
  readonly body: TaskCreateBody;
}

export function useCreateTaskMutation(): UseMutationResult<
  Task,
  StapelApiError,
  Write<CreateTaskVariables>
> {
  const client = useQueryClient();
  return useMutation<Task, StapelApiError, Write<CreateTaskVariables>>({
    mutationFn: (write) => {
      const { api } = runtimeOf(write);
      return api.createTask(write.input.boardId, write.input.body);
    },
    onSuccess: (_task, { input }) => {
      invalidateBoard(client, input.boardId);
    },
  });
}

export interface UpdateTaskVariables {
  readonly taskId: string;
  readonly boardId?: string | undefined;
  readonly body: TaskUpdateBody;
}

/**
 * `priority` and `due_at` land in the card cache before the server answers; an
 * explicit `null` clears them. The text fields do not: rolling them back would
 * overwrite the draft the person typed.
 */
export function useUpdateTask(): UseMutationResult<
  Task,
  StapelApiError,
  Write<UpdateTaskVariables>
> {
  const client = useQueryClient();
  return useMutation<Task, StapelApiError, Write<UpdateTaskVariables>, CardWrite>({
    mutationFn: (write) => {
      const { api, writeTimeoutMs } = runtimeOf(write);
      const { taskId, body } = write.input;
      return sendCardWrite(client, cardOf(write), () =>
        api.updateTask(taskId, body, {
          signal: deadlineSignal(writeTimeoutMs),
        })
      );
    },
    // A retry would line up behind later writes and land an older value last.
    retry: false,
    onMutate: (write) => {
      const { body } = write.input;
      return beginCardWrite(client, cardOf(write), {
        ...(body.priority !== undefined ? { priority: body.priority } : {}),
        ...(body.due_at !== undefined ? { due_at: body.due_at } : {}),
      });
    },
    onError: (_error, write, context) => {
      refuseCardWrite(client, cardOf(write), context);
    },
    onSuccess: async (task, write, context) => {
      await acceptCardWrite(client, cardOf(write), context, task);
      invalidateBoard(client, write.input.boardId ?? task.board_id);
    },
    onSettled: (_task, _error, write) => {
      const card = cardOf(write);
      if (!settleCardWrite(client, card)) return;
      void client.invalidateQueries({
        queryKey: tasksQueryKeys.task(card.taskId, card.scopeKey),
        exact: true,
      });
    },
  });
}

export interface CardVariables {
  readonly taskId: string;
  readonly boardId?: string | undefined;
}

export function useArchiveTask(): UseMutationResult<
  ArchivedResponse,
  StapelApiError,
  Write<CardVariables>
> {
  const client = useQueryClient();
  return useMutation<ArchivedResponse, StapelApiError, Write<CardVariables>>({
    mutationFn: (write) => {
      const { api } = runtimeOf(write);
      return api.archiveTask(write.input.taskId);
    },
    onSuccess: (_answer, { input: { taskId, boardId } }) => {
      void client.invalidateQueries({ queryKey: tasksQueryKeys.task(taskId) });
      if (boardId !== undefined) invalidateBoard(client, boardId);
    },
  });
}

export interface MoveVariables {
  readonly taskId: string;
  readonly toColumn: string;
  readonly index: number;
}

/**
 * The move call itself. Deliberately WITHOUT `onSuccess` cache surgery: the
 * optimistic placement and its rollback belong to `useBoard`, which owns the
 * assembled board map and the machine that decides whether an outcome keeps
 * the card where it was dropped.
 */
export function useMoveTask(): UseMutationResult<
  MoveResponse,
  StapelApiError,
  Write<MoveVariables>
> {
  return useMutation<MoveResponse, StapelApiError, Write<MoveVariables>>({
    mutationFn: (write) => {
      const { api } = runtimeOf(write);
      const { taskId, toColumn, index } = write.input;
      return api.moveTask(taskId, toColumn, index);
    },
  });
}

export interface AssignVariables extends CardVariables {
  readonly ids: readonly string[];
}

export function useAssign(): UseMutationResult<
  Task,
  StapelApiError,
  Write<AssignVariables>
> {
  const client = useQueryClient();
  return useMutation<Task, StapelApiError, Write<AssignVariables>, CardWrite>({
    mutationFn: (write) => {
      const { api, writeTimeoutMs } = runtimeOf(write);
      const { taskId, ids } = write.input;
      return sendCardWrite(client, cardOf(write), () =>
        api.assign(taskId, ids, { signal: deadlineSignal(writeTimeoutMs) })
      );
    },
    // A retry would line up behind later writes and land an older value last.
    retry: false,
    onMutate: (write) => beginCardWrite(client, cardOf(write), {}),
    onError: (_error, write, context) => {
      refuseCardWrite(client, cardOf(write), context);
    },
    onSuccess: async (task, write, context) => {
      await acceptCardWrite(client, cardOf(write), context, task);
      invalidateBoard(client, write.input.boardId ?? task.board_id);
    },
    onSettled: (_task, _error, write) => {
      const card = cardOf(write);
      if (!settleCardWrite(client, card)) return;
      void client.invalidateQueries({
        queryKey: tasksQueryKeys.task(card.taskId, card.scopeKey),
        exact: true,
      });
    },
  });
}

export interface CommentVariables {
  readonly taskId: string;
  readonly body: string;
}

export function useAddComment(): UseMutationResult<
  Comment,
  StapelApiError,
  Write<CommentVariables>
> {
  const client = useQueryClient();
  return useMutation<Comment, StapelApiError, Write<CommentVariables>>({
    mutationFn: (write) => {
      const { api } = runtimeOf(write);
      return api.addComment(write.input.taskId, { body: write.input.body });
    },
    onSuccess: (_comment, { input: { taskId } }) => {
      void client.invalidateQueries({
        queryKey: tasksQueryKeys.comments(taskId),
      });
    },
  });
}

export interface ChecklistItemVariables {
  readonly taskId: string;
  readonly text: string;
}

export function useAddChecklistItem(): UseMutationResult<
  ChecklistItem,
  StapelApiError,
  Write<ChecklistItemVariables>
> {
  const client = useQueryClient();
  return useMutation<ChecklistItem, StapelApiError, Write<ChecklistItemVariables>>({
    mutationFn: (write) => {
      const { api } = runtimeOf(write);
      return api.addChecklistItem(write.input.taskId, {
        text: write.input.text,
      });
    },
    onSuccess: (_item, { input: { taskId } }) => {
      void client.invalidateQueries({
        queryKey: tasksQueryKeys.checklist(taskId),
      });
      void client.invalidateQueries({ queryKey: tasksQueryKeys.task(taskId) });
    },
  });
}

export interface ChecklistStateVariables {
  readonly taskId: string;
  readonly itemId: string;
  readonly state: ChecklistState;
}

export function useSetChecklistState(): UseMutationResult<
  ChecklistItem,
  StapelApiError,
  Write<ChecklistStateVariables>
> {
  const client = useQueryClient();
  return useMutation<ChecklistItem, StapelApiError, Write<ChecklistStateVariables>>({
    mutationFn: (write) => {
      const { api } = runtimeOf(write);
      const { taskId, itemId, state } = write.input;
      return api.setChecklistState(taskId, itemId, state);
    },
    onSuccess: (_item, { input: { taskId } }) => {
      void client.invalidateQueries({
        queryKey: tasksQueryKeys.checklist(taskId),
      });
      void client.invalidateQueries({ queryKey: tasksQueryKeys.task(taskId) });
    },
  });
}
