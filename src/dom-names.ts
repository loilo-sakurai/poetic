// JSX に書ける HTML の属性名とイベント名(許可の一覧)。型(jsx-runtime.ts の JSX)と、実行時の検査(render.ts)が読む。
// 属性名は HTML の名前のまま(class、for、readonly、tabindex)。React の名前(className、htmlFor、readOnly)は書けない。
// ハイフンを含む名前(data-*、aria-*、http-equiv)は TypeScript の JSX が照合しないので、ここには書かない。
// SVG と MathML、カスタム要素(名前にハイフン)は、要素の一覧がないので照合しない。

/** どの HTML 要素にも書ける属性(style は書けない) */
export const GLOBAL_ATTRS = [
  "accesskey", "autocapitalize", "autocorrect", "autofocus", "class", "contenteditable", "dir", "draggable", "enterkeyhint",
  "exportparts", "hidden", "id", "inert", "inputmode", "is", "itemid", "itemprop", "itemref", "itemscope", "itemtype", "lang",
  "nonce", "part", "popover", "role", "slot", "spellcheck", "tabindex", "title", "translate", "writingsuggestions",
] as const;

const MEDIA = ["src", "crossorigin", "preload", "autoplay", "loop", "muted", "controls"] as const;
const FORM_SUBMIT = ["formaction", "formenctype", "formmethod", "formnovalidate", "formtarget"] as const;

/** 要素ごとの属性(GLOBAL_ATTRS に足すもの)。ここにない HTML 要素は GLOBAL_ATTRS だけ */
export const ELEMENT_ATTRS = {
  a: ["href", "target", "download", "ping", "rel", "hreflang", "type", "referrerpolicy"],
  area: ["alt", "coords", "shape", "href", "target", "download", "ping", "rel", "referrerpolicy"],
  audio: [...MEDIA],
  base: ["href", "target"],
  blockquote: ["cite"],
  button: ["command", "commandfor", "disabled", "form", ...FORM_SUBMIT, "name", "popovertarget", "popovertargetaction", "type", "value"],
  canvas: ["width", "height"],
  col: ["span"],
  colgroup: ["span"],
  data: ["value"],
  del: ["cite", "datetime"],
  details: ["name", "open"],
  dialog: ["open", "closedby"],
  embed: ["src", "type", "width", "height"],
  fieldset: ["disabled", "form", "name"],
  form: ["action", "autocomplete", "enctype", "method", "name", "novalidate", "target", "rel"],
  iframe: ["src", "srcdoc", "name", "sandbox", "allow", "allowfullscreen", "width", "height", "referrerpolicy", "loading"],
  img: ["alt", "src", "srcset", "sizes", "crossorigin", "usemap", "ismap", "width", "height", "referrerpolicy", "decoding", "loading", "fetchpriority"],
  input: [
    "accept", "alt", "autocomplete", "capture", "checked", "dirname", "disabled", "form", ...FORM_SUBMIT, "height", "list", "max", "maxlength",
    "min", "minlength", "multiple", "name", "pattern", "placeholder", "popovertarget", "popovertargetaction", "readonly", "required", "size",
    "src", "step", "type", "value", "width",
  ],
  ins: ["cite", "datetime"],
  label: ["for"],
  li: ["value"],
  link: ["href", "crossorigin", "rel", "as", "media", "hreflang", "type", "sizes", "imagesrcset", "imagesizes", "referrerpolicy", "integrity", "blocking", "color", "disabled", "fetchpriority"],
  map: ["name"],
  meta: ["name", "content", "charset", "media"],
  meter: ["value", "min", "max", "low", "high", "optimum"],
  object: ["data", "type", "name", "form", "width", "height"],
  ol: ["reversed", "start", "type"],
  optgroup: ["disabled", "label"],
  option: ["disabled", "label", "selected", "value"],
  output: ["for", "form", "name"],
  progress: ["value", "max"],
  q: ["cite"],
  script: ["src", "type", "nomodule", "async", "defer", "crossorigin", "integrity", "referrerpolicy", "blocking", "fetchpriority"],
  select: ["autocomplete", "disabled", "form", "multiple", "name", "required", "size"],
  slot: ["name"],
  source: ["type", "media", "src", "srcset", "sizes", "width", "height"],
  style: ["media", "blocking"],
  td: ["colspan", "rowspan", "headers"],
  template: ["shadowrootmode", "shadowrootdelegatesfocus", "shadowrootclonable", "shadowrootserializable"],
  textarea: ["autocomplete", "cols", "dirname", "disabled", "form", "maxlength", "minlength", "name", "placeholder", "readonly", "required", "rows", "wrap"],
  th: ["colspan", "rowspan", "headers", "scope", "abbr"],
  time: ["datetime"],
  track: ["default", "kind", "label", "src", "srclang"],
  video: [...MEDIA, "poster", "playsinline", "width", "height"],
} as const satisfies Partial<Record<keyof HTMLElementTagNameMap, readonly string[]>>;

/**
 * イベントの書き方(on の後ろ)→ DOM のイベント名。on の後ろは、DOM の名前を語の切れ目で大文字にしたもの(onKeyDown、onDblClick)。
 * 1 つのイベントに書き方は 1 つ。React の名前(onDoubleClick)は書けない
 */
export const EVENTS = {
  Abort: "abort", AnimationCancel: "animationcancel", AnimationEnd: "animationend", AnimationIteration: "animationiteration", AnimationStart: "animationstart",
  AuxClick: "auxclick", BeforeInput: "beforeinput", BeforeMatch: "beforematch", BeforeToggle: "beforetoggle", Blur: "blur", Cancel: "cancel",
  CanPlay: "canplay", CanPlayThrough: "canplaythrough", Change: "change", Click: "click", Close: "close", Command: "command",
  CompositionEnd: "compositionend", CompositionStart: "compositionstart", CompositionUpdate: "compositionupdate",
  ContextLost: "contextlost", ContextMenu: "contextmenu", ContextRestored: "contextrestored", Copy: "copy", CueChange: "cuechange", Cut: "cut",
  DblClick: "dblclick", Drag: "drag", DragEnd: "dragend", DragEnter: "dragenter", DragLeave: "dragleave", DragOver: "dragover", DragStart: "dragstart",
  Drop: "drop", DurationChange: "durationchange", Emptied: "emptied", Ended: "ended", Error: "error", Focus: "focus", FocusIn: "focusin",
  FocusOut: "focusout", FormData: "formdata", FullscreenChange: "fullscreenchange", FullscreenError: "fullscreenerror",
  GotPointerCapture: "gotpointercapture", Input: "input", Invalid: "invalid", KeyDown: "keydown", KeyPress: "keypress", KeyUp: "keyup",
  Load: "load", LoadedData: "loadeddata", LoadedMetadata: "loadedmetadata", LoadStart: "loadstart", LostPointerCapture: "lostpointercapture",
  MouseDown: "mousedown", MouseEnter: "mouseenter", MouseLeave: "mouseleave", MouseMove: "mousemove", MouseOut: "mouseout",
  MouseOver: "mouseover", MouseUp: "mouseup", Paste: "paste", Pause: "pause", Play: "play", Playing: "playing",
  PointerCancel: "pointercancel", PointerDown: "pointerdown", PointerEnter: "pointerenter", PointerLeave: "pointerleave",
  PointerMove: "pointermove", PointerOut: "pointerout", PointerOver: "pointerover", PointerRawUpdate: "pointerrawupdate", PointerUp: "pointerup",
  Progress: "progress", RateChange: "ratechange", Reset: "reset", Resize: "resize", Scroll: "scroll", ScrollEnd: "scrollend",
  SecurityPolicyViolation: "securitypolicyviolation", Seeked: "seeked", Seeking: "seeking", Select: "select",
  SelectionChange: "selectionchange", SelectStart: "selectstart", SlotChange: "slotchange", Stalled: "stalled", Submit: "submit",
  Suspend: "suspend", TimeUpdate: "timeupdate", Toggle: "toggle", TouchCancel: "touchcancel", TouchEnd: "touchend", TouchMove: "touchmove",
  TouchStart: "touchstart", TransitionCancel: "transitioncancel", TransitionEnd: "transitionend", TransitionRun: "transitionrun",
  TransitionStart: "transitionstart", VolumeChange: "volumechange", Waiting: "waiting", Wheel: "wheel",
} as const satisfies Record<string, keyof HTMLElementEventMap>;

/** onX={…} の X(EVENTS のキー)から DOM のイベント名。書けない名前なら undefined */
export function eventName(prop: string): string | undefined {
  return Object.hasOwn(EVENTS, prop) ? EVENTS[prop as keyof typeof EVENTS] : undefined;
}

/** React の書き方 → HTML の書き方(実行時のエラーの文面に使う) */
export const REACT_NAMES: Readonly<Record<string, string>> = {
  className: "class", htmlFor: "for", readOnly: "readonly", tabIndex: "tabindex", maxLength: "maxlength", minLength: "minlength",
  contentEditable: "contenteditable", spellCheck: "spellcheck", autoFocus: "autofocus", autoComplete: "autocomplete",
  colSpan: "colspan", rowSpan: "rowspan", crossOrigin: "crossorigin", encType: "enctype", noValidate: "novalidate",
  inputMode: "inputmode", enterKeyHint: "enterkeyhint", accessKey: "accesskey", srcSet: "srcset", dateTime: "datetime",
  onDoubleClick: "onDblClick",
};
