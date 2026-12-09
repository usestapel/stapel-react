/**
 * The chat composition's glyphs: 24-unit outline paths in `currentColor`, so
 * every icon takes its colour from the control it sits in (a token role) and
 * none of them carries a colour of its own. Decorative by construction — the
 * control that holds one carries the accessible name.
 */
import type { ReactElement } from "react";

function glyph(path: string, filled = false): () => ReactElement {
  return function Glyph(): ReactElement {
    return (
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        focusable="false"
        fill={filled ? "currentColor" : "none"}
        stroke={filled ? "none" : "currentColor"}
        strokeWidth={filled ? undefined : 2}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={path} />
      </svg>
    );
  };
}

export const PaperclipIcon: () => ReactElement = glyph(
  "M21 11.5l-8.6 8.6a5.5 5.5 0 0 1-7.8-7.8l8.6-8.6a3.7 3.7 0 0 1 5.2 5.2l-8.6 8.6a1.8 1.8 0 0 1-2.6-2.6l7.9-7.9"
);
export const MicIcon: () => ReactElement = glyph(
  "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3"
);
export const SendIcon: () => ReactElement = glyph("M12 19V5M5 12l7-7 7 7");
export const LockIcon: () => ReactElement = glyph(
  "M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z"
);
export const CloseIcon: () => ReactElement = glyph("M6 6l12 12M18 6L6 18");
export const PlayIcon: () => ReactElement = glyph("M8 5.5v13l11-6.5z", true);
export const PauseIcon: () => ReactElement = glyph("M7 5h3.5v14H7zM13.5 5H17v14h-3.5z", true);
export const ClockIcon: () => ReactElement = glyph("M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2");
export const CheckIcon: () => ReactElement = glyph("M4 12.5l5 5L20 6.5");
export const DoubleCheckIcon: () => ReactElement = glyph("M1.5 12.5l5 5L17.5 6.5M11 16l1.5 1.5L23 7");
export const ErrorIcon: () => ReactElement = glyph(
  "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7.5v5.5M12 16.5v.01"
);
export const CameraIcon: () => ReactElement = glyph(
  "M4 7h3l2-3h6l2 3h3v13H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z"
);
export const VideoIcon: () => ReactElement = glyph("M3 6h12v12H3zM15 10l6-3v10l-6-3");
export const GalleryIcon: () => ReactElement = glyph(
  "M3 4h18v16H3zM3 16l5-5 5 5 3-3 5 5M15.5 9.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z"
);
export const FileIcon: () => ReactElement = glyph("M14 3H6v18h12V7zM14 3v4h4");
export const PinIcon: () => ReactElement = glyph(
  "M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z"
);
export const ReplyIcon: () => ReactElement = glyph("M10 8L4 13l6 5M4 13h10a6 6 0 0 1 6 6v1");
export const CopyIcon: () => ReactElement = glyph("M9 9h11v11H9zM5 15H4V4h11v1");
export const EditIcon: () => ReactElement = glyph("M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4");
export const DeleteIcon: () => ReactElement = glyph("M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3");
export const ChevronStartIcon: () => ReactElement = glyph("M15 5l-7 7 7 7");
export const RetryIcon: () => ReactElement = glyph("M4 12a8 8 0 1 0 2.3-5.7M4 4v4h4");
