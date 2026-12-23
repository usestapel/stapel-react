/**
 * `<TaskSheet>` — one card, opened over the board: a bottom sheet on a phone,
 * a 720px modal above the tablet breakpoint (`SkinDialog` owns that rule).
 *
 * ── Save on blur, per field ───────────────────────────────────────────────
 *
 * `PATCH tasks/{id}` takes only the keys it is given, so there is no form-wide
 * "Save" here and no draft to lose: each field commits when it loses focus and
 * `savingField` says which one is in flight. A failure is therefore
 * attributable — "the description did not save" rather than "something failed".
 *
 * ── Two things this sheet refuses to fake ─────────────────────────────────
 *
 * 1. **Assignees.** stapel-tasks stores opaque user ids and resolves none of
 *    them; there is no member search in the module. With no `userPicker` seam
 *    filled by the host, the sheet shows the ids it has (through `userLabel`,
 *    or as initials) and states why they cannot be changed here — instead of a
 *    "type a UUID" box nobody can use.
 * 2. **Custom fields.** `Board.feature_defs` are stapel-attributes FeatureDefs
 *    and their editors live in `@stapel/attributes-react`, an L2 pair this one
 *    does not import. `renderFeatures` is the slot; unfilled with defs present
 *    it renders a named `SlotPlaceholder` (loud in dev, nothing in prod) rather
 *    than a silent gap where the fields should be.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import {
  Button,
  Checkbox,
  Dropdown,
  Flex,
  Input,
  List,
  Select,
  Tag,
  Typography,
} from "antd";
import type { InputRef } from "antd";
import {
  SlotPlaceholder,
  actionAvailable,
  actionBlocked,
  firstBlock,
  matchLoad,
  useFormat,
  useT,
} from "@stapel/core";
import { handleComposerKeyDown } from "@stapel/core/dom";
import { spacing } from "@stapel/tokens";
import {
  EmptyState,
  ErrorAlert,
  GatedButton,
  GatedControl,
  LoadBoundary,
  LoadList,
  SkinConfirm,
  SkinDialog,
  SkinTheme,
  SHEET_WRAPPER_CLASS,
} from "@stapel/tokens-antd/skin";
import type { ChecklistState } from "../api/enums.js";
import type { ChecklistItem, Column, Task } from "../api/types.js";
import { useTask } from "../headless/useTask.js";
import type { TaskBag, TaskFieldName } from "../headless/useTask.js";
import { TASKS_I18N_KEYS } from "../i18n/keys.js";
import { useTasksRuntime } from "../model/context.js";
import { idInitials } from "../model/format.js";
import { MoreGlyph } from "./icons.js";
import { columnLabel } from "./labels.js";
import { hostFailure } from "./failure.js";
import { useTitleAttempt } from "./titleAttempt.js";
import {
  TASK_SHEET_CLEAR,
  TASK_SHEET_NO_PRIORITY,
  fieldErrorTestId,
  savingTestId,
} from "./testIds.js";
import { SHEET_WIDTH } from "./types.js";
import type {
  PhoneSheetHeight,
  TasksErrorRenderer,
  ThemeModeProp,
} from "./types.js";

/** The select value of "no priority"; the wire gets `null`. */
const NO_PRIORITY = "none";

const FULL_MARK = "data-stapel-tasks-sheet-full";
const FULL_WRAPPER = `.${SHEET_WRAPPER_CLASS}:has([${FULL_MARK}])`;
/** Outranks the skin's content-fit sheet sizing by the `:has` clause. Only the
 * phone's sheet has this wrapper, so the desktop modal is untouched. */
const FULL_SHEET_CSS = [
  `${FULL_WRAPPER}{height:100dvh !important;max-height:100dvh !important;border-radius:0 !important;padding-top:env(safe-area-inset-top)}`,
  `${FULL_WRAPPER}>*{height:100%;max-height:100%;flex:1 1 auto}`,
].join("\n");

export interface TaskSheetProps extends ThemeModeProp {
  readonly open: boolean;
  readonly taskId?: string;
  readonly onClose: () => void;
  /** The board's columns, so the sheet can offer a move. */
  readonly columns?: readonly Column[];
  /** Runs the move. Without it the column select states why it cannot. */
  readonly onColumnChange?: (columnKey: string) => void;
  /** The board's `feature_defs`; a non-empty list opens the features slot. */
  readonly featureDefs?: readonly unknown[];
  /** The host's attributes editors — see the module note above. */
  readonly renderFeatures?: (args: {
    readonly features: Readonly<Record<string, unknown>>;
    readonly featureDefs: readonly unknown[];
    readonly disabled: boolean;
  }) => ReactNode;
  /** The sheet on a phone. Default `"content"`: as tall as the card. */
  readonly phoneSheetHeight?: PhoneSheetHeight;
  /** The host's own view of a card that could not be read. */
  readonly renderError?: TasksErrorRenderer;
  readonly "data-testid"?: string;
}

export function TaskSheet(props: TaskSheetProps): ReactElement {
  const t = useT();
  const bag = useTask(props.open ? props.taskId : undefined);
  const [archiving, setArchiving] = useState(false);
  const failedView =
    bag.task.status === "failed"
      ? hostFailure(props.renderError, bag.task.error, bag.refetch)
      : undefined;

  return (
    <SkinTheme
      surface="bare"
      {...(props.mode !== undefined ? { mode: props.mode } : {})}
    >
      <SkinDialog
        open={props.open}
        onClose={props.onClose}
        // The card's own name, not the name of the field that holds it: the
        // header read "Title" over every card in the fleet (visual pass).
        title={matchLoad(bag.task, {
          loading: () => t(TASKS_I18N_KEYS.taskSheetTitle),
          failed: () => t(TASKS_I18N_KEYS.taskSheetTitle),
          ready: (row) =>
            row.title.trim() === "" ? t(TASKS_I18N_KEYS.taskSheetTitle) : row.title,
        })}
        dismissLabel={t(TASKS_I18N_KEYS.dialogDismiss)}
        width={SHEET_WIDTH}
        data-testid={props["data-testid"] ?? "tasks-task-sheet"}
      >
        {props.phoneSheetHeight === "full" ? (
          <>
            <style href="stapel-tasks-sheet-full" precedence="default">
              {FULL_SHEET_CSS}
            </style>
            <div hidden {...{ [FULL_MARK]: "" }} />
          </>
        ) : null}
        {failedView !== undefined ? (
          failedView
        ) : (
        <LoadBoundary
          state={bag.task}
          onRetry={bag.refetch}
          skeletonRows={5}
          testId="tasks-task"
        >
          {(task) => (
            <TaskBody
              // One body per card: drafts never carry over to another one.
              key={task.id}
              task={task}
              bag={bag}
              archiving={archiving}
              onArchiving={setArchiving}
              onClose={props.onClose}
              {...(props.columns !== undefined ? { columns: props.columns } : {})}
              {...(props.onColumnChange !== undefined
                ? { onColumnChange: props.onColumnChange }
                : {})}
              {...(props.featureDefs !== undefined
                ? { featureDefs: props.featureDefs }
                : {})}
              {...(props.renderFeatures !== undefined
                ? { renderFeatures: props.renderFeatures }
                : {})}
            />
          )}
        </LoadBoundary>
        )}
      </SkinDialog>
    </SkinTheme>
  );
}

interface TaskBodyProps {
  readonly task: Task;
  readonly bag: TaskBag;
  readonly archiving: boolean;
  readonly onArchiving: (next: boolean) => void;
  readonly onClose: () => void;
  readonly columns?: readonly Column[];
  readonly onColumnChange?: (columnKey: string) => void;
  readonly featureDefs?: readonly unknown[];
  readonly renderFeatures?: TaskSheetProps["renderFeatures"];
}

function TaskBody(props: TaskBodyProps): ReactElement {
  const t = useT();
  const format = useFormat();
  const runtime = useTasksRuntime();
  const { bag, task } = props;
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description);
  const [comment, setComment] = useState("");
  const [step, setStep] = useState("");

  const serverDue = (task.due_at ?? "").slice(0, 10);
  const [due, setDue] = useState(serverDue);
  // What the server holds or was last sent, so nothing is saved twice.
  const sentDue = useRef(serverDue);
  const dueInput = useRef<HTMLInputElement | null>(null);

  // A refetch (or a different card) replaces the drafts: an input that kept a
  // stale value after the server answered would show one thing and save
  // another.
  useEffect(() => {
    setTitle(task.title);
  }, [task.id, task.title]);
  useEffect(() => {
    setDescription(task.description);
  }, [task.id, task.description]);
  useEffect(() => {
    setDue(serverDue);
    sentDue.current = serverDue;
  }, [task.id, serverDue, bag.fieldErrors.due_at]);

  const canEdit = bag.canEdit;
  const columns = props.columns ?? [];
  const columnGate = firstBlock(
    canEdit,
    props.onColumnChange === undefined || columns.length === 0
      ? actionBlocked(TASKS_I18N_KEYS.gateNoColumnChange)
      : actionAvailable()
  );
  const assignGate = firstBlock(
    canEdit,
    runtime.userPicker === null
      ? actionBlocked(TASKS_I18N_KEYS.gateNoPicker)
      : actionAvailable()
  );
  // A refusal is kept in `bag.fieldErrors` and rendered under its field.
  const save = (body: Parameters<TaskBag["update"]>[0]): void => {
    bag.update(body).catch(() => undefined);
  };

  const saveDue = (value: string): void => {
    sentDue.current = value;
    save({ due_at: value === "" ? null : `${value}T00:00:00Z` });
  };
  // A date input reads "" while a date is half typed, so typing saves nothing.
  const commitDue = (input: HTMLInputElement): void => {
    if (due === sentDue.current) return;
    if (due === "" && input.validity.badInput) setDue(serverDue);
    else saveDue(due);
  };
  // Escape unmounts the body without a blur: the last render's draft is saved.
  const flushDue = useRef<() => void>(() => undefined);
  flushDue.current = () => {
    if (dueInput.current !== null) commitDue(dueInput.current);
  };
  useLayoutEffect(
    () => () => {
      flushDue.current();
    },
    []
  );
  const clearControl = (
    entry: (typeof TASK_SHEET_CLEAR)["due"]
  ): { clearIcon: ReactElement } => ({
    clearIcon: (
      <span
        role="img"
        aria-label={t(entry.labelKey)}
        data-testid={entry.testId}
        data-analytics="none"
        data-analytics-reason={entry.reason}
      >
        {"×"}
      </span>
    ),
  });
  // Outside the field's label: neither text belongs to the field's name.
  const fieldStatus = (field: TaskFieldName): ReactElement => (
    <>
      <span role="status">
        {bag.savingFields.includes(field) ? (
          <Typography.Text type="secondary" data-testid={savingTestId(field)}>
            {t(TASKS_I18N_KEYS.taskSaving)}
          </Typography.Text>
        ) : null}
      </span>
      <ErrorAlert
        thrown={bag.fieldErrors[field]}
        variant="inline"
        testId={fieldErrorTestId(field)}
      />
    </>
  );

  const sendComment = useCallback(() => {
    if (comment.trim() === "") return;
    void bag.addComment(comment.trim()).then(
      () => {
        setComment("");
      },
      () => {
        // Rendered from `bag.commentError`.
      }
    );
  }, [bag, comment]);

  const assignees = task.assignee_ids ?? [];
  const features = (task.features ?? {}) as Readonly<Record<string, unknown>>;
  const featureDefs = props.featureDefs ?? [];

  return (
    <Flex vertical gap={spacing[4]} data-testid="tasks-task-body">
      {task.is_archived === true ? (
        <ErrorAlert
          message={t(TASKS_I18N_KEYS.taskArchived)}
          testId="tasks-task-archived"
        />
      ) : null}
      <GatedControl gate={canEdit} testId="tasks-task-title-gate">
        {(bind) => (
          <Input
            {...bind}
            value={title}
            aria-label={t(TASKS_I18N_KEYS.taskTitle)}
            onChange={(event) => {
              setTitle(event.target.value);
            }}
            onBlur={() => {
              if (title.trim() !== "" && title !== task.title) {
                save({ title: title.trim() });
              }
            }}
            data-testid="tasks-task-title"
          />
        )}
      </GatedControl>

      {fieldStatus("title")}

      <label>
        <Typography.Text>{t(TASKS_I18N_KEYS.taskDescription)}</Typography.Text>
        <GatedControl gate={canEdit} testId="tasks-task-description-gate">
          {(bind) => (
            <Input.TextArea
              {...bind}
              value={description}
              rows={3}
              placeholder={t(TASKS_I18N_KEYS.taskDescriptionPlaceholder)}
              onChange={(event) => {
                setDescription(event.target.value);
              }}
              onBlur={() => {
                if (description !== task.description) {
                  save({ description });
                }
              }}
              data-testid="tasks-task-description"
            />
          )}
        </GatedControl>
      </label>
      {fieldStatus("description")}

      {/* The board's own fields are part of the CARD's content, so they sit
          with the title and the description — above the workflow controls the
          board applies to it. Below the assignees they were the last thing in
          a sheet that scrolls, which on a phone is a section nobody scrolled
          to (visual pass M-6: the variant documenting them photographed the
          same frame as the one without them). */}
      {featureDefs.length > 0 ? (
        <Flex vertical gap={spacing[2]}>
          <Typography.Text strong>
            {t(TASKS_I18N_KEYS.taskFeatures)}
          </Typography.Text>
          {props.renderFeatures?.({
            features,
            featureDefs,
            disabled: !canEdit.available,
          }) ?? <SlotPlaceholder name="renderFeatures" />}
        </Flex>
      ) : null}

      <Flex gap={spacing[3]} wrap>
        <label style={{ flex: "1 1 12ch" }}>
          <Typography.Text>{t(TASKS_I18N_KEYS.taskColumn)}</Typography.Text>
          <GatedControl gate={columnGate} testId="tasks-task-column-gate">
            {(bind) => (
              <Select
                {...bind}
                value={task.column}
                style={{ width: "100%" }}
                onChange={(value: string) => {
                  props.onColumnChange?.(value);
                }}
                options={columns.map((column) => ({
                  value: column.key,
                  label: columnLabel(t, column),
                }))}
                data-testid="tasks-task-column"
              />
            )}
          </GatedControl>
        </label>

        <div style={{ flex: "1 1 10ch" }}>
          <label>
          <Typography.Text>{t(TASKS_I18N_KEYS.taskPriority)}</Typography.Text>
          <GatedControl gate={canEdit} testId="tasks-task-priority-gate">
            {(bind) => (
              <Select
                {...bind}
                allowClear={
                  task.priority == null
                    ? false
                    : clearControl(TASK_SHEET_CLEAR.priority)
                }
                value={task.priority ?? NO_PRIORITY}
                style={{ width: "100%" }}
                onChange={(value: number | string | undefined) => {
                  save({ priority: typeof value === "number" ? value : null });
                }}
                // antd's clear is pointer-only; the option serves the keyboard.
                options={[
                  {
                    value: NO_PRIORITY,
                    label: (
                      <span
                        data-testid={TASK_SHEET_NO_PRIORITY.testId}
                        data-analytics="none"
                        data-analytics-reason={TASK_SHEET_NO_PRIORITY.reason}
                      >
                        {t(TASK_SHEET_NO_PRIORITY.labelKey)}
                      </span>
                    ),
                  },
                  ...runtime.priorityScale.map((row) => ({
                    value: row.value,
                    label: t(row.labelKey),
                  })),
                ]}
                data-testid="tasks-task-priority"
              />
            )}
          </GatedControl>
          </label>
          {fieldStatus("priority")}
        </div>

        <div style={{ flex: "1 1 12ch" }}>
          <label>
          <Typography.Text>{t(TASKS_I18N_KEYS.taskDue)}</Typography.Text>
          <GatedControl gate={canEdit} testId="tasks-task-due-gate">
            {(bind) => (
              <Input
                {...bind}
                type="date"
                ref={(handle: InputRef | null) => {
                  // Kept after detach: the unmount flush still reads it.
                  if (handle?.input) dueInput.current = handle.input;
                }}
                allowClear={
                  canEdit.available ? clearControl(TASK_SHEET_CLEAR.due) : false
                }
                value={due}
                onChange={(event) => {
                  setDue(event.target.value);
                }}
                onClear={() => {
                  setDue("");
                  saveDue("");
                }}
                onBlur={(event) => {
                  commitDue(event.target);
                }}
                onPressEnter={(event) => {
                  commitDue(event.currentTarget);
                }}
                data-testid="tasks-task-due"
                data-analytics="none"
                data-analytics-reason="a field edit; the pair's events cover no card fields"
              />
            )}
          </GatedControl>
          </label>
          {fieldStatus("due_at")}
        </div>
      </Flex>

      <Flex vertical gap={spacing[2]}>
        <Typography.Text strong>
          {t(TASKS_I18N_KEYS.taskAssignees)}
        </Typography.Text>
        {runtime.userPicker !== null ? (
          <GatedControl gate={assignGate} testId="tasks-task-assignees-gate">
            {(bind) =>
              runtime.userPicker?.render({
                value: assignees,
                onChange: (next) => {
                  bag.assign(next).catch(() => undefined);
                },
                // A host slot renders its own control, out of reach of the
                // gate's suppression — so this one stays a plain verdict.
                disabled: bind["aria-disabled"] === true || bind.disabled,
              })
            }
          </GatedControl>
        ) : (
          <Flex vertical gap={spacing[1]}>
            <Flex gap={spacing[1]} wrap>
              {assignees.length === 0 ? (
                <Typography.Text type="secondary">
                  {t(TASKS_I18N_KEYS.taskAssigneesEmpty)}
                </Typography.Text>
              ) : (
                assignees.map((userId) => (
                  <Tag key={userId}>
                    {runtime.userLabel === null
                      ? idInitials(userId)
                      : runtime.userLabel(userId)}
                  </Tag>
                ))
              )}
            </Flex>
            <Typography.Text type="secondary" data-testid="tasks-task-no-picker">
              {t(TASKS_I18N_KEYS.taskAssigneesReadOnly)}
            </Typography.Text>
          </Flex>
        )}
        {fieldStatus("assignee_ids")}
      </Flex>

      <ChecklistSection
        bag={bag}
        step={step}
        onStep={setStep}
        editGate={canEdit}
      />

      <CommentsSection
        bag={bag}
        comment={comment}
        onComment={setComment}
        editGate={canEdit}
        onSend={sendComment}
      />

      <Flex vertical gap={spacing[1]}>
        {task.created_at != null && task.created_at !== "" ? (
          <Typography.Text type="secondary">
            {t(TASKS_I18N_KEYS.taskCreated, {
              date: format.dateTime(task.created_at) ?? task.created_at,
            })}
          </Typography.Text>
        ) : null}
        {task.completed_at != null && task.completed_at !== "" ? (
          <Typography.Text type="secondary">
            {t(TASKS_I18N_KEYS.taskCompleted, {
              date: format.dateTime(task.completed_at) ?? task.completed_at,
            })}
          </Typography.Text>
        ) : null}
      </Flex>

      <ErrorAlert
        thrown={bag.archiveError}
        variant="inline"
        testId="tasks-task-archive-error"
      />
      <Flex justify="flex-end">
        <GatedButton
          gate={canEdit}
          danger
          onClick={() => {
            props.onArchiving(true);
          }}
          testId="tasks-task-archive"
          data-analytics="none"
          data-analytics-reason="opens the archive confirm; the archive itself is a board refetch"
        >
          {t(TASKS_I18N_KEYS.taskArchive)}
        </GatedButton>
      </Flex>

      <SkinConfirm
        open={props.archiving}
        danger
        title={t(TASKS_I18N_KEYS.taskArchiveQuestion)}
        confirmLabel={t(TASKS_I18N_KEYS.taskArchive)}
        confirming={bag.archiving}
        onConfirm={() => {
          bag.archive().then(
            () => {
              props.onArchiving(false);
              props.onClose();
            },
            // The sheet stays open with `bag.archiveError` in it.
            () => {
              props.onArchiving(false);
            }
          );
        }}
        onCancel={() => {
          props.onArchiving(false);
        }}
        data-testid="tasks-task-archive-confirm"
      />
    </Flex>
  );
}

function ChecklistSection(props: {
  readonly bag: TaskBag;
  readonly step: string;
  readonly onStep: (next: string) => void;
  readonly editGate: ReturnType<typeof firstBlock>;
}): ReactElement {
  const t = useT();
  const { bag } = props;
  const titled = useTitleAttempt(props.step, props.editGate);
  const add = (): void => {
    if (!titled.attempt()) return;
    bag.addItem(props.step.trim()).catch(() => undefined);
    props.onStep("");
  };
  return (
    <Flex vertical gap={spacing[2]}>
      <Typography.Text strong>{t(TASKS_I18N_KEYS.taskChecklist)}</Typography.Text>
      <ErrorAlert
        thrown={bag.checklistError}
        variant="inline"
        testId="tasks-checklist-error"
      />
      <LoadList
        state={bag.checklist}
        testId="tasks-checklist"
        empty={
          <EmptyState
            compact
            title={t(TASKS_I18N_KEYS.checklistEmpty)}
            testId="tasks-checklist-empty"
          />
        }
      >
        {(items) => (
          <Flex vertical gap={spacing[1]}>
            {items.map((item) => (
              <ChecklistRow
                key={item.id}
                item={item}
                disabled={!props.editGate.available}
                onState={(state) => {
                  bag.setItemState(item.id, state).catch(() => undefined);
                }}
              />
            ))}
          </Flex>
        )}
      </LoadList>
      <Flex gap={spacing[1]} align="flex-start">
        <Input
          size="small"
          {...titled.inputProps}
          value={props.step}
          placeholder={t(TASKS_I18N_KEYS.checklistPlaceholder)}
          aria-label={t(TASKS_I18N_KEYS.checklistAdd)}
          onChange={(event) => {
            titled.typed();
            props.onStep(event.target.value);
          }}
          onPressEnter={add}
          data-analytics="none"
          data-analytics-reason="Enter is a shortcut for the add button; adding a step is not a funnel event"
          data-testid="tasks-checklist-input"
        />
        <GatedButton
          gate={titled.gate}
          size="small"
          loading={bag.addingItem}
          onClick={add}
          testId="tasks-checklist-add"
          data-analytics="none"
          data-analytics-reason="the state change is measured by tasks.checklist.stateChanged; adding a step is not a funnel event"
        >
          {t(TASKS_I18N_KEYS.checklistAdd)}
        </GatedButton>
      </Flex>
      {titled.hint}
    </Flex>
  );
}

function ChecklistRow(props: {
  readonly item: ChecklistItem;
  readonly disabled: boolean;
  readonly onState: (state: ChecklistState) => void;
}): ReactElement {
  const t = useT();
  const { item } = props;
  const failed = item.state === "failed";
  return (
    <Flex align="center" gap={spacing[2]} data-testid={`tasks-step-${item.id}`}>
      <Checkbox
        checked={item.state === "done"}
        disabled={props.disabled}
        aria-label={
          item.state === "done"
            ? t(TASKS_I18N_KEYS.checklistMarkPending, { text: item.text })
            : t(TASKS_I18N_KEYS.checklistMarkDone, { text: item.text })
        }
        onChange={(event) => {
          props.onState(event.target.checked ? "done" : "pending");
        }}
        data-testid={`tasks-step-check-${item.id}`}
      />
      <Typography.Text delete={item.state === "done"}>
        {item.text}
      </Typography.Text>
      {failed ? (
        <Tag color="error">{t(TASKS_I18N_KEYS.checklistStateFailed)}</Tag>
      ) : null}
      <Dropdown
        trigger={["click"]}
        disabled={props.disabled}
        menu={{
          items: [
            {
              key: "failed",
              label: t(TASKS_I18N_KEYS.checklistMarkFailed, { text: item.text }),
            },
            {
              key: "pending",
              label: t(TASKS_I18N_KEYS.checklistMarkPending, { text: item.text }),
            },
            {
              key: "done",
              label: t(TASKS_I18N_KEYS.checklistMarkDone, { text: item.text }),
            },
          ],
          onClick: (info) => {
            props.onState(info.key as ChecklistState);
          },
        }}
      >
        <Button
          type="text"
          size="small"
          aria-label={t(TASKS_I18N_KEYS.checklistMore, { text: item.text })}
          data-testid={`tasks-step-more-${item.id}`}
          data-analytics="none"
          data-analytics-reason="opens the state menu; the state change itself emits tasks.checklist.stateChanged"
        >
          <MoreGlyph />
        </Button>
      </Dropdown>
    </Flex>
  );
}

function CommentsSection(props: {
  readonly bag: TaskBag;
  readonly comment: string;
  readonly onComment: (next: string) => void;
  readonly editGate: ReturnType<typeof firstBlock>;
  readonly onSend: () => void;
}): ReactElement {
  const t = useT();
  const format = useFormat();
  const runtime = useTasksRuntime();
  const { bag } = props;
  const titled = useTitleAttempt(
    props.comment,
    props.editGate,
    TASKS_I18N_KEYS.gateCommentEmpty
  );
  const send = (): void => {
    if (titled.attempt()) props.onSend();
  };
  return (
    <Flex vertical gap={spacing[2]}>
      <Typography.Text strong>{t(TASKS_I18N_KEYS.taskComments)}</Typography.Text>
      <ErrorAlert
        thrown={bag.commentError}
        variant="inline"
        testId="tasks-comment-error"
      />
      <LoadList
        state={bag.comments}
        testId="tasks-comments"
        empty={
          <EmptyState
            compact
            title={t(TASKS_I18N_KEYS.commentEmpty)}
            testId="tasks-comments-empty"
          />
        }
      >
        {(rows) => (
          <List
            size="small"
            dataSource={[...rows]}
            renderItem={(row) => (
              <List.Item key={row.id}>
                <List.Item.Meta
                  title={
                    row.author_id === null
                      ? t(TASKS_I18N_KEYS.taskAssigneesEmpty)
                      : runtime.userLabel === null
                        ? idInitials(row.author_id)
                        : runtime.userLabel(row.author_id)
                  }
                  description={row.body}
                />
                <Typography.Text type="secondary">
                  {format.dateTime(row.created_at) ?? row.created_at}
                </Typography.Text>
              </List.Item>
            )}
          />
        )}
      </LoadList>
      <GatedControl gate={props.editGate} testId="tasks-comment-gate">
        {(bind) => (
          <Input.TextArea
            {...bind}
            {...titled.inputProps}
            value={props.comment}
            rows={2}
            placeholder={t(TASKS_I18N_KEYS.commentPlaceholder)}
            aria-label={t(TASKS_I18N_KEYS.commentPlaceholder)}
            onChange={(event) => {
              titled.typed();
              props.onComment(event.target.value);
            }}
            onKeyDown={(event) => {
              handleComposerKeyDown(event, { onSend: send, onChange: props.onComment });
            }}
            data-testid="tasks-comment-input"
            data-analytics="none"
            data-analytics-reason="Enter is a shortcut for the send button; the posted comment is measured by tasks.comment.added"
          />
        )}
      </GatedControl>
      {titled.hint}
      <Flex align="center" justify="space-between" gap={spacing[2]} wrap>
        <Typography.Text type="secondary">
          {t(TASKS_I18N_KEYS.commentHint)}
        </Typography.Text>
        <GatedButton
          gate={titled.gate}
          type="primary"
          size="small"
          loading={bag.addingComment}
          onClick={send}
          testId="tasks-comment-send"
          data-analytics="none"
          data-analytics-reason="the posted comment is measured by tasks.comment.added on success, not by the click"
        >
          {t(TASKS_I18N_KEYS.commentSend)}
        </GatedButton>
      </Flex>
    </Flex>
  );
}
