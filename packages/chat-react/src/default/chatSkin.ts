/**
 * The default chat composition's geometry and its stylesheet.
 *
 * Every size here is the canonical messenger composition shared with the
 * Kotlin skin (bubble 18 with 6 toward a grouped neighbour, a 7 tail, a 44
 * attach disc, a pill of 42.5 with a 36 send disc inside, …). They are not
 * spacing steps and are named here once so a change lands in one place.
 * Colours are token roles only — the sheet reads `--stapel-*` variables, so
 * light and dark follow the theme the skin root is painted under.
 *
 * One hoisted `<style>` (React 19 dedupes it by `href`) carries the rules an
 * inline style cannot state: corner sets per group position, the tail mask,
 * `:hover` / `:focus-visible`, keyframes and the reduced-motion arm.
 */
import { createElement } from "react";
import type { ReactElement } from "react";

/** Chat composition geometry, in CSS pixels. */
export const CHAT_GEOMETRY = {
  listSidePadding: 12,
  gapInGroup: 2,
  gapBetweenGroups: 6,
  dayChipPaddingInline: 12,
  dayChipPaddingBlock: 5,
  dayChipMargin: 8,
  bubbleRadius: 18,
  bubbleGroupedRadius: 6,
  bubbleTail: 7,
  bubblePaddingInline: 12,
  bubblePaddingBlock: 8,
  bubbleMediaPadding: 4,
  bubbleMaxWidthPercent: 85,
  bubbleMaxWidth: 850,
  ticks: 15,
  errorIcon: 20,
  composerPaddingInline: 8,
  composerPaddingBlock: 10,
  composerGap: 4,
  disc: 44,
  discIcon: 20,
  pillRadius: 26,
  pillMinHeight: 42.5,
  pillInnerPadding: 3,
  sendDisc: 36,
  stripRadius: 20,
  stripBar: 3,
  stripClose: 32,
  lockBadge: 32,
  lockBadgeRadius: 16,
  lockIcon: 18,
  lockOffset: 52,
  recordDot: 8,
  recordBarPadding: 14,
  recordGap: 10,
  /** The slide hint fades out over this run before the held disc's edge. */
  hintFade: 16,
  /** Air between the hint lane's end and the held disc. */
  hintClearance: 6,
  pictureInset: 1,
  pictureMaxWidth: 240,
  pictureMinAspect: 0.6,
  pictureMaxAspect: 2,
  pictureGap: 2,
  mediaBadgeRadius: 10,
  mediaBadgeOffset: 6,
  voiceWidth: 200,
  playDisc: 40,
  fileDisc: 40,
  mapWidth: 240,
  mapHeight: 140,
  swipeReply: 56,
  /** The square thumbnail of a quoted picture or clip. */
  quoteThumb: 36,
  /** How long a jumped-to message stays lit, fading out over the second half. */
  flashMs: 1500,
  /** How long the "no longer here" note of a failed jump stays up. */
  jumpNoteMs: 3000,
} as const;

/** Voice gesture thresholds and timings. */
export const VOICE_GESTURE = {
  /** Slide this far toward the start edge to cancel (sticky). */
  cancelDistance: 96,
  /** Slide this far up to lock. */
  lockDistance: 80,
  /** Shorter recordings are dropped. */
  minDurationMs: 300,
  /** The mic disc while held, at rest and at the cancel threshold. */
  heldScale: 2,
  heldScaleAtCancel: 1.5,
  /** Blink period of the recording dot. */
  blinkMs: 600,
} as const;

/** The class prefix every rule below lives under. */
export const CHAT_CLASS: string = "stapel-chat";

const C = CHAT_CLASS;
const G = CHAT_GEOMETRY;

/** Class names, so components and the stylesheet cannot drift apart. */
/** The composition's class names. */
export interface ChatClassNames {
  readonly list: string;
  readonly row: string;
  readonly rowOwn: string;
  readonly rowGroupStart: string;
  readonly bubble: string;
  readonly own: string;
  readonly theirs: string;
  readonly tail: string;
  readonly media: string;
  readonly text: string;
  readonly meta: string;
  readonly metaSpacer: string;
  readonly metaOnMedia: string;
  readonly metaInline: string;
  readonly mediaStack: string;
  readonly quote: string;
  readonly quoteThumb: string;
  readonly quoteBody: string;
  readonly quoteAuthor: string;
  readonly quoteLine: string;
  readonly quoteDetail: string;
  readonly flash: string;
  readonly jump: string;
  readonly day: string;
  readonly dayFloat: string;
  readonly dayFloatOn: string;
  readonly system: string;
  readonly failed: string;
  readonly composer: string;
  readonly composerRow: string;
  readonly disc: string;
  readonly pill: string;
  readonly pillInput: string;
  readonly send: string;
  readonly sendIn: string;
  readonly micSlot: string;
  readonly micSlotHidden: string;
  readonly mic: string;
  readonly micHeld: string;
  readonly strip: string;
  readonly stripBar: string;
  readonly recordBar: string;
  readonly recordDot: string;
  readonly recordHint: string;
  readonly lock: string;
  readonly lockOn: string;
  readonly menuItem: string;
  readonly tileButton: string;
  readonly playDisc: string;
  readonly badge: string;
  readonly focusable: string;
  readonly pos: (position: string) => string;
}

export const chatClass: ChatClassNames = {
  list: `${C}-list`,
  row: `${C}-row`,
  rowOwn: `${C}-row-own`,
  rowGroupStart: `${C}-row-group-start`,
  bubble: `${C}-bubble`,
  own: `${C}-own`,
  theirs: `${C}-theirs`,
  tail: `${C}-tail`,
  media: `${C}-media`,
  pos: (position: string): string => `${C}-pos-${position}`,
  text: `${C}-text`,
  meta: `${C}-meta`,
  metaSpacer: `${C}-meta-spacer`,
  metaOnMedia: `${C}-meta-media`,
  metaInline: `${C}-meta-inline`,
  mediaStack: `${C}-media-stack`,
  quote: `${C}-quote`,
  quoteThumb: `${C}-quote-thumb`,
  quoteBody: `${C}-quote-body`,
  quoteAuthor: `${C}-quote-author`,
  quoteLine: `${C}-quote-line`,
  quoteDetail: `${C}-quote-detail`,
  flash: `${C}-flash`,
  jump: `${C}-jump`,
  day: `${C}-day`,
  dayFloat: `${C}-day-float`,
  dayFloatOn: `${C}-day-float-on`,
  system: `${C}-system`,
  failed: `${C}-failed`,
  composer: `${C}-composer`,
  composerRow: `${C}-composer-row`,
  disc: `${C}-disc`,
  pill: `${C}-pill`,
  pillInput: `${C}-pill-input`,
  send: `${C}-send`,
  sendIn: `${C}-send-in`,
  micSlot: `${C}-mic-slot`,
  micSlotHidden: `${C}-mic-slot-hidden`,
  mic: `${C}-mic`,
  micHeld: `${C}-mic-held`,
  strip: `${C}-strip`,
  stripBar: `${C}-strip-bar`,
  recordBar: `${C}-record-bar`,
  recordDot: `${C}-record-dot`,
  recordHint: `${C}-record-hint`,
  lock: `${C}-lock`,
  lockOn: `${C}-lock-on`,
  menuItem: `${C}-menu-item`,
  tileButton: `${C}-tile-button`,
  playDisc: `${C}-play-disc`,
  badge: `${C}-badge`,
  focusable: `${C}-focusable`,
};

/** The `href` the hoisted sheet is deduped under. */
export const CHAT_STYLE_HREF: string = `${C}-composition`;

function px(value: number): string {
  return `${String(value)}px`;
}

const v = (name: string): string => `var(--stapel-${name})`;

/**
 * The tail: an S-curve horn 7 wide at the bubble's bottom corner, drawn as a
 * mask so its fill is the bubble's own surface token in either theme.
 */
function tailMask(side: "end" | "start"): string {
  const path =
    side === "end"
      ? "M0 0C0 7 3 11 7 13H0Z"
      : "M7 0C7 7 4 11 0 13H7Z";
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 7 13'><path d='${path}'/></svg>`;
  return `url("data:image/svg+xml;utf8,${svg}")`;
}

/** The whole composition's stylesheet. */
export function chatSkinCss(): string {
  const r = px(G.bubbleRadius);
  const opaque = v("text");
  // A frame inset by the bubble's padding takes the bubble's corner less the inset.
  const inset = (radius: string): string =>
    radius === "0" ? "0" : `max(0px,calc(${radius} - ${px(G.pictureInset)}))`;
  const g = px(G.bubbleGroupedRadius);
  const own = chatClass.own;
  const theirs = chatClass.theirs;
  const corners = (
    side: "own" | "theirs",
    position: string,
    topNear: string,
    bottomNear: string
  ): string => {
    const cls = side === "own" ? own : theirs;
    const near = side === "own" ? ["top-right", "bottom-right"] : ["top-left", "bottom-left"];
    const selector = `.${chatClass.bubble}.${cls}.${chatClass.pos(position)}`;
    return (
      `${selector}{border-${near[0] ?? ""}-radius:${topNear};border-${near[1] ?? ""}-radius:${bottomNear}}` +
      `${selector} .${chatClass.mediaStack}{border-${near[0] ?? ""}-radius:${inset(topNear)};` +
      `border-${near[1] ?? ""}-radius:${inset(bottomNear)}}`
    );
  };
  return [
    `.${chatClass.list}{display:flex;flex-direction:column;padding:${px(G.dayChipMargin)} ${px(G.listSidePadding)};` +
      `background:${v("surface-sunken")};border-radius:${v("radius-lg")}}`,
    `.${chatClass.row}{display:flex;margin-top:${px(G.gapInGroup)};touch-action:pan-y;` +
      `transition:transform 160ms ease-out;-webkit-touch-callout:none}`,
    `.${chatClass.rowGroupStart}{margin-top:${px(G.gapBetweenGroups)}}`,
    `.${chatClass.rowOwn}{justify-content:flex-end}`,
    `.${chatClass.bubble}{position:relative;box-sizing:border-box;min-width:0;` +
      `max-width:min(${String(G.bubbleMaxWidthPercent)}%,${px(G.bubbleMaxWidth)});` +
      `padding:${px(G.bubblePaddingBlock)} ${px(G.bubblePaddingInline)};border-radius:${r};` +
      `color:${v("text")};overflow-wrap:anywhere;width:fit-content;user-select:none;-webkit-user-select:none}`,
    `@media (pointer:fine){.${chatClass.bubble}{user-select:text;-webkit-user-select:text}}`,
    // One message, one bubble: the media sets the width, a caption wraps to it.
    `.${chatClass.bubble}.${chatClass.media}{padding:${px(G.pictureInset)};width:min-content}`,
    `.${chatClass.bubble}.${chatClass.media} .${chatClass.mediaStack}{border-radius:${inset(r)};overflow:hidden}`,
    // A quote above the media never widens the bubble past it.
    `.${chatClass.bubble}.${chatClass.media} .${chatClass.quote}{contain:inline-size}`,
    `.${chatClass.bubble}.${chatClass.media} .${chatClass.text}{padding:${px(G.bubbleMediaPadding)} ${px(
      G.bubblePaddingInline - G.pictureInset
    )} ${px(G.bubblePaddingBlock - G.pictureInset)}}`,
    `.${own}{background:${v("brand-subtle")}}`,
    `.${theirs}{background:${v("surface-raised")};box-shadow:${v("elevation-low")}}`,
    corners("own", "first", r, g),
    corners("own", "middle", g, g),
    corners("own", "last", g, "0"),
    corners("own", "single", r, "0"),
    corners("theirs", "first", r, g),
    corners("theirs", "middle", g, g),
    corners("theirs", "last", g, "0"),
    corners("theirs", "single", r, "0"),
    `.${chatClass.bubble}.${chatClass.media} .${chatClass.mediaStack}.${chatClass.mediaStack}[data-captioned="true"]{` +
      `border-bottom-left-radius:0;border-bottom-right-radius:0}`,
    `.${chatClass.tail}::after{content:"";position:absolute;bottom:0;width:${px(G.bubbleTail)};` +
      `height:13px;background:inherit;-webkit-mask:var(--${C}-tail) no-repeat;mask:var(--${C}-tail) no-repeat}`,
    `.${chatClass.tail}.${own}::after{right:-${px(G.bubbleTail)};--${C}-tail:${tailMask("end")}}`,
    `.${chatClass.tail}.${theirs}::after{left:-${px(G.bubbleTail)};--${C}-tail:${tailMask("start")}}`,
    `.${chatClass.text}.${chatClass.text}{white-space:pre-wrap;margin:0}`,
    `.${chatClass.metaSpacer}.${chatClass.metaSpacer}{display:inline-flex;visibility:hidden;margin-inline-start:${px(8)};` +
      `font-size:${v("font-size-xs")};line-height:1}`,
    `.${chatClass.meta}.${chatClass.meta}{position:absolute;right:${px(G.bubblePaddingInline - 2)};bottom:${px(5)};` +
      `display:inline-flex;align-items:center;gap:2px;font-size:${v("font-size-xs")};line-height:1;` +
      `color:${v("text-muted")};white-space:nowrap;pointer-events:none}`,
    `.${chatClass.metaInline}.${chatClass.metaInline}{display:inline-flex;align-items:center;gap:2px;flex:none;` +
      `margin-inline-start:auto;font-size:${v("font-size-xs")};line-height:1;color:${v("text-muted")};white-space:nowrap}`,
    `.${chatClass.metaOnMedia}.${chatClass.metaOnMedia}{right:${px(G.mediaBadgeOffset)};bottom:${px(G.mediaBadgeOffset)};` +
      `padding:2px 6px;border-radius:${px(G.mediaBadgeRadius)};color:${v("text")};` +
      `background:color-mix(in srgb,${v("surface-sunken")} 78%,transparent)}`,
    // A percentage width makes a button contribute nothing to the bubble's
    // intrinsic width; `stretch` fills the bubble and still lets the quote size it.
    `.${chatClass.quote}.${chatClass.quote}{display:flex;align-items:center;gap:${px(6)};` +
      `width:-moz-available;width:-webkit-fill-available;width:stretch;box-sizing:border-box;` +
      `margin-bottom:${px(4)};padding:${px(3)} ${px(8)};border:0;border-inline-start:${px(G.stripBar)} solid ${v("brand")};` +
      `border-radius:${px(4)};background:color-mix(in srgb,${v("brand")} 10%,transparent);` +
      `text-align:start;color:inherit;font:inherit;cursor:pointer}`,
    `.${chatClass.quote}[data-clickable="false"]{cursor:default}`,
    `.${chatClass.quoteThumb}{flex:none;display:block;width:${px(G.quoteThumb)};height:${px(G.quoteThumb)};` +
      `border-radius:${px(4)};overflow:hidden;background:${v("surface-sunken")}}`,
    `.${chatClass.quoteBody}{flex:1 1 auto;min-width:0;display:flex;flex-direction:column}`,
    `.${chatClass.quoteAuthor}.${chatClass.quoteAuthor},.${chatClass.quoteLine}.${chatClass.quoteLine}{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;` +
      `font-size:${v("font-size-sm")};line-height:${v("line-height-sm")}}`,
    `.${chatClass.quoteAuthor}.${chatClass.quoteAuthor}{color:${v("brand")};font-weight:600}`,
    `.${chatClass.quoteLine}.${chatClass.quoteLine}{color:${v("text-muted")}}`,
    `.${chatClass.quoteDetail}{margin-inline-start:${px(4)};font-variant-numeric:tabular-nums}`,
    // A jumped-to message: the row and the bubble lit, holding, then fading.
    `.${chatClass.flash}.${chatClass.flash}{border-radius:${v("radius-md")};` +
      `background-color:color-mix(in srgb,${v("brand")} 16%,transparent);` +
      `animation:${C}-flash-row ${String(G.flashMs)}ms ease-out both}`,
    `.${chatClass.flash} .${chatClass.bubble}::before{content:"";position:absolute;inset:0;z-index:1;border-radius:inherit;` +
      `background:color-mix(in srgb,${v("brand")} 28%,transparent);pointer-events:none;` +
      `animation:${C}-flash-bubble ${String(G.flashMs)}ms ease-out both}`,
    `@keyframes ${C}-flash-row{0%,45%{background-color:color-mix(in srgb,${v("brand")} 16%,transparent)}` +
      `100%{background-color:transparent}}`,
    `@keyframes ${C}-flash-bubble{0%,45%{opacity:1}100%{opacity:0}}`,
    `.${chatClass.jump}{position:sticky;top:${px(G.dayChipMargin)};z-index:3;height:0;display:flex;` +
      `justify-content:center;overflow:visible;pointer-events:none}`,
    `.${chatClass.jump} > span{display:inline-flex;align-items:center;gap:${px(6)};margin-top:${px(G.dayChipMargin)}}`,
    `.${chatClass.day}.${chatClass.day}{align-self:center;margin:${px(G.dayChipMargin)} 0;` +
      `padding:${px(G.dayChipPaddingBlock)} ${px(G.dayChipPaddingInline)};border-radius:${v("radius-full")};` +
      `background:${v("surface-raised")};color:${v("text-muted")};font-size:${v("font-size-xs")};` +
      `line-height:${v("line-height-xs")};box-shadow:${v("elevation-low")}}`,
    `.${chatClass.dayFloat}{position:sticky;top:${px(G.dayChipMargin)};z-index:2;height:0;display:flex;` +
      `justify-content:center;overflow:visible;pointer-events:none;opacity:0;transition:opacity 300ms}`,
    `.${chatClass.dayFloat} > span{margin-top:0}`,
    `.${chatClass.dayFloatOn}{opacity:1}`,
    `.${chatClass.system}.${chatClass.system}{align-self:center;max-width:85%;margin:${px(G.gapBetweenGroups)} 0;text-align:center;` +
      `color:${v("text-muted")};font-size:${v("font-size-xs")}}`,
    `.${chatClass.failed}.${chatClass.failed}{align-self:flex-end;display:inline-flex;align-items:center;gap:${px(4)};` +
      `color:${v("error")};font-size:${v("font-size-xs")}}`,
    `.${chatClass.composer}{display:flex;flex-direction:column;gap:${px(6)};` +
      `padding:${px(G.composerPaddingBlock)} ${px(G.composerPaddingInline)};` +
      `padding-bottom:max(${px(G.composerPaddingBlock)},env(safe-area-inset-bottom))}`,
    `.${chatClass.composerRow}{display:flex;align-items:flex-end;gap:${px(G.composerGap)};position:relative}`,
    `.${chatClass.disc}{flex:none;display:inline-flex;align-items:center;justify-content:center;` +
      `width:${px(G.disc)};height:${px(G.disc)};border-radius:50%;padding:0;cursor:pointer;` +
      `border:1px solid ${v("border-subtle")};background:${v("surface-raised")};color:${v("text")};` +
      `box-shadow:${v("elevation-low")}}`,
    `.${chatClass.disc} svg{width:${px(G.discIcon)};height:${px(G.discIcon)}}`,
    `.${chatClass.disc}:disabled{cursor:not-allowed;opacity:.5}`,
    `.${chatClass.focusable}:focus-visible{outline:2px solid ${v("focus-ring")};outline-offset:2px}`,
    `.${chatClass.pill}{flex:1;min-width:0;display:flex;align-items:flex-end;gap:${px(4)};` +
      `min-height:${px(G.pillMinHeight)};box-sizing:border-box;padding:${px(G.pillInnerPadding)};` +
      `padding-inline-start:${px(G.bubblePaddingInline)};border-radius:${px(G.pillRadius)};` +
      `border:1px solid ${v("border-subtle")};background:${v("surface-raised")};box-shadow:${v("elevation-low")}}`,
    `.${chatClass.pill}:focus-within{border-color:${v("brand")}}`,
    `.${chatClass.pillInput}{flex:1;min-width:0;align-self:center}`,
    `.${chatClass.pillInput}.${chatClass.pillInput} textarea,.${chatClass.pillInput}.${chatClass.pillInput}.ant-input{border:0!important;box-shadow:none!important;` +
      `background:transparent!important;padding:${px(6)} 0!important;resize:none;font-size:${v("font-size-md")};` +
      `line-height:${v("line-height-md")};color:${v("text")}}`,
    `.${chatClass.send}{flex:none;display:inline-flex;align-items:center;justify-content:center;` +
      `width:${px(G.sendDisc)};height:${px(G.sendDisc)};border:0;border-radius:50%;padding:0;cursor:pointer;` +
      `background:${v("brand")};color:${v("text-on-accent")};animation:${C}-pop 180ms ease-out}`,
    `.${chatClass.send} svg{width:${px(G.discIcon)};height:${px(G.discIcon)}}`,
    `.${chatClass.send}:disabled{opacity:.6;cursor:progress}`,
    `@keyframes ${C}-pop{from{opacity:0;transform:scale(.6)}to{opacity:1;transform:scale(1)}}`,
    `.${chatClass.micSlot}{flex:none;width:${px(G.disc)};overflow:visible;opacity:1;` +
      `transition:width 300ms ease,opacity 300ms ease,margin 300ms ease}`,
    `.${chatClass.micSlotHidden}{width:0;opacity:0;margin-inline-start:-${px(4)};pointer-events:none}`,
    `.${chatClass.mic}{position:relative;touch-action:none;user-select:none;-webkit-user-select:none;` +
      `transition:transform 200ms cubic-bezier(.3,1.4,.6,1),background 150ms}`,
    `.${chatClass.micHeld}{background:${v("brand")};color:${v("text-on-accent")};border-color:${v("brand")};` +
      `transition:background 150ms;z-index:3}`,
    `.${chatClass.strip}{display:flex;align-items:center;gap:${px(8)};padding:${px(4)} ${px(4)} ${px(4)} ${px(8)};` +
      `border-radius:${px(G.stripRadius)};background:${v("surface-raised")};box-shadow:${v("elevation-low")}}`,
    `.${chatClass.stripBar}{flex:none;align-self:stretch;width:${px(G.stripBar)};border-radius:2px;background:${v("brand")}}`,
    `.${chatClass.recordBar}{flex:1;min-width:0;display:flex;align-items:center;gap:${px(G.recordGap)};` +
      `height:${px(G.pillMinHeight)};box-sizing:border-box;padding:0 ${px(G.recordBarPadding)};` +
      `border-radius:${v("radius-full")};background:${v("surface-raised")};box-shadow:${v("elevation-low")};` +
      `font-variant-numeric:tabular-nums}`,
    `.${chatClass.recordDot}{flex:none;width:${px(G.recordDot)};height:${px(G.recordDot)};border-radius:50%;` +
      `background:${v("error")};animation:${C}-blink ${String(VOICE_GESTURE.blinkMs * 2)}ms step-end infinite}`,
    `@keyframes ${C}-blink{0%{opacity:1}50%{opacity:.15}}`,
    `.${chatClass.recordHint}{flex:1;min-width:0;display:flex;justify-content:center;align-items:center;` +
      `gap:${px(4)};color:${v("text-muted")};white-space:nowrap;overflow:hidden}`,
    // A mask reads only alpha: any opaque token draws the visible part.
    // The held hint: centred while it fits, start-aligned once it does not, and
    // faded out at the lane's end so no word runs under the held disc.
    `.${chatClass.recordHint}[data-testid="chat-voice-slide"]{justify-content:flex-start;` +
      `-webkit-mask-image:linear-gradient(to left,transparent,${opaque} ${px(G.hintFade)});` +
      `mask-image:linear-gradient(to left,transparent,${opaque} ${px(G.hintFade)})}`,
    `.${chatClass.recordHint}[data-testid="chat-voice-slide"] > span{margin-inline:auto;min-width:0}`,
    // Sliding, the words leave through the lane's start: they fade there too.
    `.${chatClass.recordHint}[data-sliding="true"]{` +
      `-webkit-mask-image:linear-gradient(to left,transparent,${opaque} ${px(G.hintFade)},${opaque} calc(100% - ${px(G.hintFade)}),transparent);` +
      `mask-image:linear-gradient(to left,transparent,${opaque} ${px(G.hintFade)},${opaque} calc(100% - ${px(G.hintFade)}),transparent)}`,
    `.${chatClass.recordHint}[data-testid="chat-voice-slide"]:dir(rtl){` +
      `-webkit-mask-image:linear-gradient(to right,transparent,${opaque} ${px(G.hintFade)});` +
      `mask-image:linear-gradient(to right,transparent,${opaque} ${px(G.hintFade)})}`,
    `.${chatClass.lock}{position:absolute;right:${px((G.disc - G.lockBadge) / 2)};bottom:${px(G.lockOffset + G.disc / 2)};` +
      `display:flex;align-items:center;justify-content:center;width:${px(G.lockBadge)};height:${px(G.lockBadge)};` +
      `border-radius:${px(G.lockBadgeRadius)};border:1px solid ${v("border-subtle")};box-sizing:border-box;` +
      `background:${v("surface-overlay")};color:${v("text-muted")};` +
      `box-shadow:${v("elevation-medium")};z-index:4}`,
    `.${chatClass.lock} svg{width:${px(G.lockIcon)};height:${px(G.lockIcon)}}`,
    `.${chatClass.lockOn}{color:${v("brand")}}`,
    `.${chatClass.menuItem}.${chatClass.menuItem}{display:flex;align-items:center;gap:${px(12)};width:100%;min-height:${px(G.disc)};` +
      `padding:0 ${px(12)};border:0;border-radius:${v("radius-md")};background:transparent;color:${v("text")};` +
      `font:inherit;text-align:start;cursor:pointer}`,
    `.${chatClass.menuItem}:hover{background:${v("surface-sunken")}}`,
    `.${chatClass.menuItem} svg{width:${px(G.discIcon)};height:${px(G.discIcon)};color:${v("brand")}}`,
    `.${chatClass.tileButton}.${chatClass.tileButton}{position:relative;display:block;padding:0;border:0;background:none;` +
      `color:inherit;font:inherit;text-align:start;cursor:pointer}`,
    `.${chatClass.playDisc}{display:inline-flex;align-items:center;justify-content:center;flex:none;` +
      `width:${px(G.playDisc)};height:${px(G.playDisc)};border-radius:50%;border:0;padding:0;cursor:pointer;` +
      `background:${v("brand")};color:${v("text-on-accent")}}`,
    `.${chatClass.playDisc} svg{width:${px(G.discIcon)};height:${px(G.discIcon)}}`,
    `.${chatClass.badge}.${chatClass.badge}{position:absolute;padding:2px 6px;border-radius:${px(G.mediaBadgeRadius)};` +
      `font-size:${v("font-size-xs")};line-height:${v("line-height-xs")};color:${v("text")};` +
      `background:color-mix(in srgb,${v("surface-sunken")} 78%,transparent)}`,
    `@media (prefers-reduced-motion:reduce){.${chatClass.row},.${chatClass.micSlot},.${chatClass.mic},` +
      `.${chatClass.send},.${chatClass.dayFloat},.${chatClass.flash},.${chatClass.flash} .${chatClass.bubble}::before{transition:none;animation:none}` +
      `.${chatClass.recordDot}{animation:none}}`,
  ].join("");
}

/** The composition's stylesheet, hoisted once per document (React 19 dedupes by `href`). */
export function ChatSkinStyle(): ReactElement {
  return createElement("style", { href: CHAT_STYLE_HREF, precedence: "default" }, chatSkinCss());
}
