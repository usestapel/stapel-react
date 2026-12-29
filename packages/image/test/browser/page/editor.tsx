/**
 * `<ImageEditor>` filling the page, and the headless core on `window.__editor`.
 * `?lang=ru|es` sets the copy, `mode=crop` the opening mode, `avatar` the avatar
 * mode, `theme=dark` the side, `file=heic|damaged` a source that does not
 * decode, `seams` the two ways out of it, `refuse` a host that does not take the
 * picked file, `convert` one that takes it a moment later. `window.__swap()` is
 * the host changing the picture by itself, `field` a text field beside the
 * editor. `box=` puts the editor in one of `BOXES`, `pad` gives the page side
 * padding of 16px.
 */
import { useState } from "react";
import type { CSSProperties, ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { I18nProvider, createI18n } from "@stapel/core";
import { ImageEditor } from "@image/default/ImageEditor.js";
import * as core from "@image/editor/index.js";
import { registerImageEditorI18n } from "@image/i18n/keys.js";
import { registerImageEditorI18nEs } from "@image/i18n/es.js";
import { registerImageEditorI18nRu } from "@image/i18n/ru.js";

declare global {
  interface Window {
    __editor: typeof core;
    /** What the editor handed back, in order. */
    __calls: string[];
    /** The host puts a picture that opens in place of the source. */
    __swap: () => void;
  }
}

const query = new URLSearchParams(location.search);
window.__editor = core;
window.__calls = [];

const SCENE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200"><rect width="1600" height="1200" fill="steelblue"/>' +
  '<circle cx="1200" cy="300" r="140" fill="gold"/><path d="M0 900L500 500L900 850L1200 600L1600 950V1200H0Z" fill="seagreen"/></svg>';
/** The first bytes of a HEIC file: enough to name the format, not to decode. */
const HEIC = new Uint8Array([0, 0, 0, 24, ...[..."ftypheic"].map((c) => c.charCodeAt(0)), 0, 0, 0, 0]);

function firstSource(): Blob {
  const file = query.get("file");
  if (file === "heic") return new File([HEIC], "photo.heic", { type: "image/heic" });
  if (file === "damaged") return new File([new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3])], "photo.jpg", { type: "image/jpeg" });
  return new Blob([SCENE], { type: "image/svg+xml" });
}

const lang = query.get("lang") ?? "en";
const i18n = createI18n({ locale: lang });
registerImageEditorI18n(i18n);
registerImageEditorI18nRu(i18n);
registerImageEditorI18nEs(i18n);

function Host() {
  const [source, setSource] = useState(firstSource);
  window.__swap = () => setSource(new Blob([SCENE], { type: "image/svg+xml" }));
  return (
    <ImageEditor
      source={source}
      mode={query.get("theme") === "dark" ? "dark" : "light"}
      {...(query.has("avatar") ? { avatar: true } : {})}
      {...(query.get("mode") === "crop" ? { options: { initialMode: "crop" as const } } : {})}
      {...(query.has("seams")
        ? {
            onPickAnother: (file: File) => {
              window.__calls.push(`another:${file.name}`);
              if (query.has("convert")) setTimeout(() => setSource(file), 300);
              else if (!query.has("refuse")) setSource(file);
            },
            onUseOriginal: (original: Blob) => window.__calls.push(`original:${String(original === source)}`),
          }
        : {})}
      onDone={() => window.__calls.push("done")}
      onCancel={() => window.__calls.push("cancel")}
    />
  );
}

/** Parents of the editor. With `inner` the editor stands in a wrapper of its own inside the parent. */
const BOXES: Record<string, CSSProperties & { inner?: CSSProperties }> = {
  row: { display: "flex", height: 500 },
  center: { display: "flex", flexDirection: "column", alignItems: "center", height: 500 },
  narrow: { display: "flex", height: 500, width: 320 },
  inline: { display: "inline-block", height: 500 },
  rowWrapper: { display: "flex", height: 500, inner: { flex: 1 } },
  indent: { display: "flex", height: 500, textIndent: 40 },
  dialog: {
    position: "fixed",
    left: "50%",
    transform: "translateX(-50%)",
    width: "fit-content",
    maxWidth: "100%",
    height: 500,
  },
  gridWrapper: { display: "grid", gridTemplateColumns: "1fr", height: 500, inner: {} },
};

function Boxed(): ReactElement {
  const box = BOXES[query.get("box") ?? ""];
  if (box === undefined) return <Host />;
  const { inner, ...outer } = box;
  return <div style={outer}>{inner === undefined ? <Host /> : <div style={inner}><Host /></div>}</div>;
}

createRoot(document.getElementById("root") as HTMLElement).render(
  <I18nProvider i18n={i18n}>
    {query.has("field") ? <input data-testid="field" /> : null}
    {query.has("pad") ? <div style={{ paddingInline: 16 }}><Boxed /></div> : <Boxed />}
  </I18nProvider>
);
