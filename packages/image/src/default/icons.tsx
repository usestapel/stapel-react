/**
 * The editor's glyphs: plain `currentColor` SVG on a 24 grid, `aria-hidden`
 * (every control that shows one carries its own accessible name).
 */
import type { ReactElement, ReactNode } from "react";
import type { EditTool } from "../editor/model.js";

function Glyph({ children }: { readonly children: ReactNode }): ReactElement {
  return (
    <svg
      viewBox="0 0 24 24"
      width="1.25em"
      height="1.25em"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export function PencilGlyph(): ReactElement {
  return (
    <Glyph>
      <path d="M4 20l4-1L19 8a2 2 0 0 0-3-3L5 16z" />
      <path d="M14 7l3 3" />
    </Glyph>
  );
}

export function ArrowGlyph(): ReactElement {
  return (
    <Glyph>
      <path d="M5 19L19 5" />
      <path d="M10 5h9v9" />
    </Glyph>
  );
}

export function LineGlyph(): ReactElement {
  return (
    <Glyph>
      <path d="M5 19L19 5" />
    </Glyph>
  );
}

export function RectGlyph(): ReactElement {
  return (
    <Glyph>
      <rect x="4" y="6" width="16" height="12" rx="1" />
    </Glyph>
  );
}

export function TextGlyph(): ReactElement {
  return (
    <Glyph>
      <path d="M5 6V4h14v2" />
      <path d="M12 4v16" />
      <path d="M9 20h6" />
    </Glyph>
  );
}

export function UndoGlyph(): ReactElement {
  return (
    <Glyph>
      <path d="M9 14L4 9l5-5" />
      <path d="M4 9h10a6 6 0 0 1 0 12h-3" />
    </Glyph>
  );
}

export function RedoGlyph(): ReactElement {
  return (
    <Glyph>
      <path d="M15 14l5-5-5-5" />
      <path d="M20 9H10a6 6 0 0 0 0 12h3" />
    </Glyph>
  );
}

export function ResetGlyph(): ReactElement {
  return (
    <Glyph>
      <path d="M3 12a9 9 0 1 0 3-6.7" />
      <path d="M3 4v5h5" />
    </Glyph>
  );
}

export function RotateLeftGlyph(): ReactElement {
  return (
    <Glyph>
      <path d="M4 4v5h5" />
      <path d="M4.5 9A8 8 0 1 1 6 17" />
    </Glyph>
  );
}

export function RotateRightGlyph(): ReactElement {
  return (
    <Glyph>
      <path d="M20 4v5h-5" />
      <path d="M19.5 9A8 8 0 1 0 18 17" />
    </Glyph>
  );
}

export function FlipHorizontalGlyph(): ReactElement {
  return (
    <Glyph>
      <path d="M12 3v18" />
      <path d="M8 7L3 17h5z" />
      <path d="M16 7l5 10h-5z" />
    </Glyph>
  );
}

export function FlipVerticalGlyph(): ReactElement {
  return (
    <Glyph>
      <path d="M3 12h18" />
      <path d="M7 8L17 3v5z" />
      <path d="M7 16l10 5v-5z" />
    </Glyph>
  );
}

export function CloseGlyph(): ReactElement {
  return (
    <Glyph>
      <path d="M6 6l12 12M18 6L6 18" />
    </Glyph>
  );
}

export function CheckGlyph(): ReactElement {
  return (
    <Glyph>
      <path d="M5 12l5 5L19 7" />
    </Glyph>
  );
}

export function CropGlyph(): ReactElement {
  return (
    <Glyph>
      <path d="M6 2v14a2 2 0 0 0 2 2h14" />
      <path d="M18 22V8a2 2 0 0 0-2-2H2" />
    </Glyph>
  );
}

/** The glyph of a drawing tool. */
export function ToolGlyph({ tool }: { readonly tool: EditTool }): ReactElement {
  switch (tool) {
    case "pencil":
      return <PencilGlyph />;
    case "arrow":
      return <ArrowGlyph />;
    case "line":
      return <LineGlyph />;
    case "rect":
      return <RectGlyph />;
    case "text":
      return <TextGlyph />;
  }
}
