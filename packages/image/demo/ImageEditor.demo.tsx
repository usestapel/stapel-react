/**
 * The image editor on a synthetic picture.
 *
 * The picture is an inline SVG turned into a `Blob`: no network, no fixture
 * on disk, and it goes through the same decode path a photo from a file input
 * does (SVG takes the `<img>` fallback of `decodePicture`). Its colours are
 * the picture's content, not the demo's chrome; the chrome is the editor's own
 * tokens.
 */
import { useMemo } from "react";
import type { ReactElement } from "react";
import { defineDemo } from "@stapel/showcase";
import type { DemoPlayContext } from "@stapel/showcase";
import { ImageEditor } from "../src/default/ImageEditor.js";
import { decodeImageEdit } from "../src/editor/format.js";
import { EDIT_PALETTE } from "../src/editor/geometry.js";
import type { ImageEditorOptions } from "../src/editor/state.js";
import type { ImageEdit } from "../src/editor/model.js";

const SCENE = [
  '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200" viewBox="0 0 1600 1200">',
  '<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">',
  '<stop offset="0" stop-color="#5b8def"/><stop offset="1" stop-color="#cfe3ff"/></linearGradient></defs>',
  '<rect width="1600" height="1200" fill="url(#sky)"/>',
  '<circle cx="1250" cy="260" r="120" fill="#ffd166"/>',
  '<path d="M0 820 L380 520 L700 800 L1020 460 L1600 860 L1600 1200 L0 1200 Z" fill="#3d6b4f"/>',
  '<path d="M0 980 Q800 860 1600 1000 L1600 1200 L0 1200 Z" fill="#2c4a37"/>',
  '<rect x="180" y="300" width="420" height="260" rx="24" fill="#ffffff" opacity="0.92"/>',
  '<rect x="220" y="350" width="300" height="28" rx="8" fill="#8aa0b8"/>',
  '<rect x="220" y="410" width="220" height="28" rx="8" fill="#b8c6d6"/>',
  '<rect x="220" y="470" width="140" height="48" rx="12" fill="#e5484d"/>',
  "</svg>",
].join("");

const paletteColor = (name: string): string =>
  EDIT_PALETTE.find((entry) => entry.name === name)?.color ?? EDIT_PALETTE[0].color;

const PRIOR_EDIT = decodeImageEdit(
  JSON.stringify({
    format: "stapel.image-edit",
    version: 1,
    source: { width: 1600, height: 1200 },
    quarterTurns: 0,
    mirrored: false,
    crop: { x: 100, y: 200, width: 1200, height: 900 },
    shapes: [
      { type: "arrow", color: paletteColor("red"), width: 10, points: [{ x: 820, y: 760 }, { x: 420, y: 520 }] },
      { type: "rect", color: paletteColor("orange"), width: 10, rect: { x: 200, y: 450, width: 180, height: 90 } },
      { type: "text", color: paletteColor("white"), size: 62, points: [{ x: 700, y: 820 }], text: "Tap here" },
    ],
  })
);

function EditorFrame(props: {
  readonly options?: ImageEditorOptions;
  readonly initialEdit?: ImageEdit;
  readonly avatar?: boolean;
  /** Open a file that is no picture, with both ways out offered. */
  readonly damaged?: boolean;
}): ReactElement {
  const damaged = props.damaged === true;
  const source = useMemo(() => new Blob([damaged ? "" : SCENE], { type: "image/svg+xml" }), [damaged]);
  return (
    <div style={{ height: "min(760px, 100vh)", display: "flex", flexDirection: "column" }}>
      <ImageEditor
        source={source}
        {...(props.options !== undefined ? { options: props.options } : {})}
        {...(props.initialEdit !== undefined ? { initialEdit: props.initialEdit } : {})}
        {...(props.avatar === true ? { avatar: true } : {})}
        {...(damaged ? { onPickAnother: () => undefined, onUseOriginal: () => undefined } : {})}
        onDone={() => undefined}
        onCancel={() => undefined}
      />
    </div>
  );
}

// The picture decodes asynchronously, so every first frame is the same
// loading spinner; each variant's state is reached by a `play` step that waits
// for the control the state is named for (the shot runner waits for it too).
const waitFor = (testId: string) => async ({ find }: DemoPlayContext): Promise<void> => {
  await find(`[data-testid="${testId}"]`);
};

export default defineDemo({
  id: "image.editor",
  title: "Image editor",
  description:
    "Crop, turn, flip and mark up a picture; the result is one stapel.image-edit document over the untouched source, rendered once on Done. The same document replays on the mobile editor.",
  component: ImageEditor,
  tokens: ["surface", "text", "border-subtle", "brand"],
  variants: {
    draw: {
      description: "Fresh picture, drawing: five tools, the shared six-colour palette, three thicknesses.",
      viewport: "desktop",
      step: "draw",
      render: () => <EditorFrame />,
      play: waitFor("image-editor-tool-pencil"),
    },
    phone: {
      description: "The same editor on a 390-wide phone with the arrow tool picked: the toolbars wrap under the picture.",
      viewport: "phone",
      step: "draw-arrow",
      render: () => <EditorFrame />,
      play: async ({ click, find }) => {
        await find('[data-testid="image-editor-tool-arrow"]');
        await click('[data-testid="image-editor-tool-arrow"]');
      },
    },
    crop: {
      description: "Crop mode: the whole frame with the crop over it, free or a fixed aspect, quarter turns and flips.",
      viewport: "desktop",
      step: "crop",
      render: () => <EditorFrame options={{ initialMode: "crop" }} />,
      play: waitFor("image-editor-aspect"),
    },
    reopened: {
      description: "Re-opened on an earlier edit (crop, an arrow, a frame and a label): it starts from the pristine source with the edit applied, never from a flattened copy.",
      viewport: "desktop",
      step: "reopened",
      render: () => <EditorFrame initialEdit={PRIOR_EDIT} />,
      play: waitFor("image-editor-canvas"),
    },
    avatar: {
      description: "Avatar mode: a square crop drawn as a circle, a zoom slider, turns and flips, no drawing tools; the result is a 512 px square, JPEG or, for a picture with transparency, PNG.",
      viewport: "phone",
      step: "avatar",
      render: () => <EditorFrame avatar />,
      play: waitFor("image-editor-zoom"),
    },
    undecodable: {
      description: "A file that does not open: what is wrong with it, another picture, the original unedited, or Cancel. A host that passes neither callback gets the words and Cancel.",
      viewport: "phone",
      step: "undecodable",
      render: () => <EditorFrame damaged />,
      play: waitFor("image-editor-load-failed"),
    },
  },
});
