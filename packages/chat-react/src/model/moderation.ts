/**
 * Room management and message moderation (stapel-chat 0.15.0).
 *
 * - `useUpdateConversation` — `PATCH /conversations/{id}`: rename, describe,
 *   close/reopen, hide or pin a room. The answer IS the conversation.
 * - `useHideMessage` / `useUnhideMessage` — a moderator's hide keeping the
 *   original. The answer is the message as THIS caller reads it (a moderator
 *   still sees the body) and replaces the row in place.
 * - `useMoveMessage` — the copy lands in another room; the original becomes a
 *   tombstone with `moved_to` here.
 *
 * Who may do what is the server's answer (`error.403.chat_not_moderator`,
 * `error.400.chat_not_a_room`, `error.400.chat_move_refused`); nothing here
 * looks at a role.
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { QueryClient, UseMutationResult } from "@tanstack/react-query";
import type { StapelApiError } from "@stapel/core";
import type { ChatMessage, Conversation, UpdateRoomRequest } from "../api/types.js";
import { useChatApi } from "./context.js";
import { chatQueryKeys } from "./queryKeys.js";
import { rereadConversationOnRefusal } from "./rooms.js";
import type { ChatThreadWindow } from "./threadWindow.js";

/** Put `message` in place of the row with its id, unless the window already
 * holds a newer revision of it. */
export function replaceThreadMessage(
  window: ChatThreadWindow,
  message: ChatMessage
): ChatThreadWindow {
  const index = window.messages.findIndex((row) => row.id === message.id);
  if (index === -1) return window;
  const current = window.messages[index];
  if (current === undefined || current.rev_seq > message.rev_seq) return window;
  const messages = [...window.messages];
  messages[index] = message;
  return { ...window, messages };
}

function settleMessage(queryClient: QueryClient, conversationId: string, message: ChatMessage): void {
  queryClient.setQueryData<ChatThreadWindow>(chatQueryKeys.thread(conversationId), (window) =>
    window === undefined ? window : replaceThreadMessage(window, message)
  );
  // The inbox line may have been this message.
  void queryClient.invalidateQueries({ queryKey: chatQueryKeys.conversations() });
}

export interface UpdateConversationVariables {
  readonly conversationId: string;
  readonly patch: UpdateRoomRequest;
}

/** `PATCH /conversations/{id}` — the answer replaces the cached conversation;
 * lists re-read (a hidden room leaves the default list, a pinned one moves). */
export function useUpdateConversation(): UseMutationResult<
  Conversation,
  StapelApiError,
  UpdateConversationVariables
> {
  const api = useChatApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars) => api.updateConversation(vars.conversationId, vars.patch),
    onSuccess: (conversation) => {
      queryClient.setQueryData(chatQueryKeys.conversation(conversation.id), conversation);
      void queryClient.invalidateQueries({ queryKey: chatQueryKeys.conversations() });
    },
  });
}

export interface HideMessageVariables {
  readonly conversationId: string;
  readonly messageId: string;
  readonly reason?: string;
}

export function useHideMessage(): UseMutationResult<ChatMessage, StapelApiError, HideMessageVariables> {
  const api = useChatApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars) => api.hideMessage(vars.conversationId, vars.messageId, vars.reason),
    onError: (error, vars) => rereadConversationOnRefusal(queryClient, vars.conversationId, error),
    onSuccess: (message, vars) => settleMessage(queryClient, vars.conversationId, message),
  });
}

export interface MessageRefVariables {
  readonly conversationId: string;
  readonly messageId: string;
}

export function useUnhideMessage(): UseMutationResult<ChatMessage, StapelApiError, MessageRefVariables> {
  const api = useChatApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars) => api.unhideMessage(vars.conversationId, vars.messageId),
    onError: (error, vars) => rereadConversationOnRefusal(queryClient, vars.conversationId, error),
    onSuccess: (message, vars) => settleMessage(queryClient, vars.conversationId, message),
  });
}

export interface EditMessageVariables extends MessageRefVariables {
  readonly body: string;
}

/** `PATCH …/messages/{id}` — the author's edit, folded in place. */
export function useEditMessage(): UseMutationResult<ChatMessage, StapelApiError, EditMessageVariables> {
  const api = useChatApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars) => api.editMessage(vars.conversationId, vars.messageId, vars.body),
    onError: (error, vars) => rereadConversationOnRefusal(queryClient, vars.conversationId, error),
    onSuccess: (message, vars) => settleMessage(queryClient, vars.conversationId, message),
  });
}

/** `DELETE …/messages/{id}` — the author's delete; the tombstone replaces the row. */
export function useDeleteMessage(): UseMutationResult<ChatMessage, StapelApiError, MessageRefVariables> {
  const api = useChatApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars) => api.deleteMessage(vars.conversationId, vars.messageId),
    onError: (error, vars) => rereadConversationOnRefusal(queryClient, vars.conversationId, error),
    onSuccess: (message, vars) => settleMessage(queryClient, vars.conversationId, message),
  });
}

export interface MoveMessageVariables extends MessageRefVariables {
  /** A room of the same scope the caller may post in. */
  readonly targetConversationId: string;
}

/** `POST …/move` — resolves with the COPY. The original row here turns into
 * a tombstone pointing at it; the target thread re-reads. */
export function useMoveMessage(): UseMutationResult<ChatMessage, StapelApiError, MoveMessageVariables> {
  const api = useChatApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars) =>
      api.moveMessage(vars.conversationId, vars.messageId, vars.targetConversationId),
    onSuccess: (copy, vars) => {
      queryClient.setQueryData<ChatThreadWindow>(
        chatQueryKeys.thread(vars.conversationId),
        (window) => {
          if (window === undefined) return window;
          const index = window.messages.findIndex((row) => row.id === vars.messageId);
          const current = window.messages[index];
          if (current === undefined) return window;
          const messages = [...window.messages];
          messages[index] = { ...current, body: "", attachments: [], moved_to: copy.id };
          return { ...window, messages };
        }
      );
      void queryClient.invalidateQueries({
        queryKey: chatQueryKeys.thread(vars.targetConversationId),
      });
      void queryClient.invalidateQueries({ queryKey: chatQueryKeys.conversations() });
    },
  });
}
