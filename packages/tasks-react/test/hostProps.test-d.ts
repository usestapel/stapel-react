/** Checked by `tsc -p tsconfig.demo.json`, not run. */
import type {
  BoardBag,
  FlowError,
  Board,
} from "../src/index.js";
import type {
  BoardCardsRefetch,
  BoardsPaneProps,
  KanbanBoardProps,
  PhoneSheetHeight,
  TaskSheetProps,
  TasksErrorRenderer,
} from "../src/default/index.js";

const poll: BoardCardsRefetch = { intervalMs: 1000, isPaused: () => false };
export const height: PhoneSheetHeight = "full";

export const renderError: TasksErrorRenderer = ({ error, retry, stale }) => {
  const shown: FlowError = error;
  retry();
  return stale ? shown.code : undefined;
};

export const boardProps: KanbanBoardProps = {
  phoneSheetHeight: height,
  cardsRefetch: poll,
  backSlot: "back",
  renderError,
  onOpenTaskRefused: (error: FlowError) => error.params,
};
export const paneProps: BoardsPaneProps = {
  onBoardCreated: (board: Board) => board.id,
  renderError,
};
export const sheetProps: Pick<TaskSheetProps, "phoneSheetHeight" | "renderError"> =
  { phoneSheetHeight: "content", renderError };

export const stale: (bag: BoardBag) => [boolean, unknown, () => void] = (bag) => [
  bag.stale,
  bag.staleError,
  bag.refresh,
];

// @ts-expect-error only the two heights
export const wrong: PhoneSheetHeight = "half";
// @ts-expect-error the interval is required
export const noInterval: BoardCardsRefetch = { isPaused: () => true };
