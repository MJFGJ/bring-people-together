"use client";

// InSync: the Instagram-style pieces of the post flow (crop, ratios, filters,
// adjustments), the feed planner behind the Instagram button, and the
// simulated Instagram connect / publish moments. Kept out of page.tsx so the
// main file stays about data and flow.

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import s from "./insync.module.css";

/* ---------- shared shapes (structural, so page.tsx can pass its own types) ---------- */

export interface PhotoLike {
  id: string;
  name: string;
  url: string | null;
  tone: number;
  uploadedBy: string;
}

export type Ratio = "original" | "1:1" | "4:5" | "3:4" | "16:9";
export type RatioMode = Ratio | "mix";

export const RATIOS: { id: RatioMode; label: string }[] = [
  { id: "original", label: "Original" },
  { id: "1:1", label: "1:1" },
  { id: "4:5", label: "4:5" },
  { id: "3:4", label: "3:4" },
  { id: "16:9", label: "16:9" },
  { id: "mix", label: "Mix" },
];

export type AdjKey =
  | "lux"
  | "brightness"
  | "contrast"
  | "structure"
  | "warmth"
  | "saturation"
  | "fade"
  | "highlights"
  | "shadows"
  | "vignette"
  | "sharpen";

export interface PhotoEdit {
  ratio?: Ratio; // only used when the post's ratio is "mix"
  x?: number; // focus point, 0-100
  y?: number;
  zoom?: number; // 1-3
  rotate?: number; // straighten, -45..45
  filter?: string;
  strength?: number; // 0-100
  adj?: Partial<Record<AdjKey, number>>;
  tint?: string | null;
  tiltShift?: "off" | "radial" | "linear";
  alt?: string;
}

export const ADJUSTMENTS: { key: AdjKey; label: string; min: number; max: number }[] = [
  { key: "lux", label: "Lux", min: 0, max: 100 },
  { key: "brightness", label: "Brightness", min: -100, max: 100 },
  { key: "contrast", label: "Contrast", min: -100, max: 100 },
  { key: "structure", label: "Structure", min: 0, max: 100 },
  { key: "warmth", label: "Temperature", min: -100, max: 100 },
  { key: "saturation", label: "Saturation", min: -100, max: 100 },
  { key: "fade", label: "Fade", min: 0, max: 100 },
  { key: "highlights", label: "Highlights", min: -100, max: 100 },
  { key: "shadows", label: "Shadows", min: -100, max: 100 },
  { key: "vignette", label: "Vignette", min: 0, max: 100 },
  { key: "sharpen", label: "Sharpen", min: 0, max: 100 },
];

export const TINTS = ["#F2C94C", "#F2994A", "#EB5757", "#E26FB5", "#9B51E0", "#2D9CDB", "#27AE60", "#56CCF2"];

interface FilterDef {
  name: string;
  css: string;
  overlay?: { color: string; blend: CSSProperties["mixBlendMode"]; opacity: number };
  vignette?: number;
}

// Close CSS stand-ins for Instagram's filters, in the order the app lists them.
export const FILTERS: FilterDef[] = [
  { name: "Normal", css: "" },
  { name: "Clarendon", css: "contrast(1.2) saturate(1.35)", overlay: { color: "#7FBBE3", blend: "overlay", opacity: 0.2 } },
  { name: "Gingham", css: "brightness(1.05) hue-rotate(-10deg) contrast(0.92)", overlay: { color: "#E6E6FA", blend: "soft-light", opacity: 0.5 } },
  { name: "Moon", css: "grayscale(1) contrast(1.1) brightness(1.1)" },
  { name: "Lark", css: "contrast(0.9) brightness(1.08) saturate(1.15)", overlay: { color: "#F2F2F2", blend: "soft-light", opacity: 0.3 } },
  { name: "Reyes", css: "sepia(0.22) brightness(1.1) contrast(0.85) saturate(0.75)", overlay: { color: "#EFCDAD", blend: "soft-light", opacity: 0.5 } },
  { name: "Juno", css: "contrast(1.15) saturate(1.4) sepia(0.08)" },
  { name: "Slumber", css: "saturate(0.66) brightness(1.05) sepia(0.12)", overlay: { color: "#45290C", blend: "lighten", opacity: 0.35 } },
  { name: "Crema", css: "sepia(0.2) contrast(0.9) saturate(0.9) brightness(1.05)" },
  { name: "Ludwig", css: "contrast(1.05) saturate(1.1) brightness(1.05) sepia(0.08)" },
  { name: "Aden", css: "hue-rotate(-20deg) contrast(0.9) saturate(0.85) brightness(1.2)", overlay: { color: "#420A0E", blend: "darken", opacity: 0.15 } },
  { name: "Perpetua", css: "contrast(1.05) brightness(1.15) saturate(1.1)", overlay: { color: "#6AB7B5", blend: "soft-light", opacity: 0.4 } },
  { name: "Amaro", css: "hue-rotate(-10deg) contrast(0.9) brightness(1.1) saturate(1.5)" },
  { name: "Mayfair", css: "contrast(1.1) saturate(1.1)", overlay: { color: "#FFC8C8", blend: "overlay", opacity: 0.3 }, vignette: 25 },
  { name: "Rise", css: "brightness(1.05) sepia(0.2) contrast(0.9) saturate(0.9)", overlay: { color: "#ECCDA9", blend: "multiply", opacity: 0.2 } },
  { name: "Hudson", css: "brightness(1.2) contrast(0.9) saturate(1.1)", overlay: { color: "#A6B1FF", blend: "multiply", opacity: 0.35 } },
  { name: "Valencia", css: "contrast(1.08) brightness(1.08) sepia(0.08)", overlay: { color: "#3A0339", blend: "exclusion", opacity: 0.4 } },
  { name: "X-Pro II", css: "sepia(0.3) contrast(1.2) saturate(1.3)", vignette: 60 },
  { name: "Sierra", css: "contrast(0.8) saturate(1.2) sepia(0.15)" },
  { name: "Willow", css: "grayscale(0.5) contrast(0.95) brightness(0.9)", overlay: { color: "#D4A9AF", blend: "overlay", opacity: 0.3 } },
  { name: "Lo-Fi", css: "saturate(1.1) contrast(1.5)", vignette: 40 },
  { name: "Inkwell", css: "sepia(0.3) contrast(1.1) brightness(1.1) grayscale(1)" },
  { name: "Hefe", css: "contrast(1.4) saturate(1.3) sepia(0.1)", vignette: 30 },
  { name: "Nashville", css: "sepia(0.2) contrast(1.2) brightness(1.05) saturate(1.2)", overlay: { color: "#F7B099", blend: "darken", opacity: 0.45 } },
  { name: "Earlybird", css: "contrast(0.9) sepia(0.2)", overlay: { color: "#D0BA8E", blend: "overlay", opacity: 0.3 }, vignette: 35 },
  { name: "Brannan", css: "sepia(0.5) contrast(1.4)", overlay: { color: "#A1B4C2", blend: "lighten", opacity: 0.25 } },
  { name: "Toaster", css: "contrast(1.5) brightness(0.9)", overlay: { color: "#804E0F", blend: "screen", opacity: 0.3 }, vignette: 30 },
  { name: "Walden", css: "brightness(1.1) hue-rotate(-10deg) sepia(0.3) saturate(1.6)", overlay: { color: "#0044CC", blend: "screen", opacity: 0.2 } },
  { name: "1977", css: "contrast(1.1) brightness(1.1) saturate(1.3)", overlay: { color: "#F36ABC", blend: "screen", opacity: 0.3 } },
  { name: "Kelvin", css: "saturate(1.4) brightness(1.05)", overlay: { color: "#FF9A00", blend: "overlay", opacity: 0.35 } },
  { name: "Skyline", css: "saturate(1.3) brightness(1.1) contrast(1.05)" },
  { name: "Dogpatch", css: "contrast(1.3) brightness(1.1)" },
  { name: "Brooklyn", css: "contrast(0.9) brightness(1.1)", overlay: { color: "#A8DFC1", blend: "overlay", opacity: 0.3 } },
  { name: "Helena", css: "saturate(1.2) contrast(1.05) sepia(0.1)", overlay: { color: "#9EAFB4", blend: "soft-light", opacity: 0.3 } },
  { name: "Ashby", css: "sepia(0.35) brightness(1.1)" },
  { name: "Charmes", css: "sepia(0.25) contrast(1.25) brightness(1.25) hue-rotate(5deg)" },
];

const filterByName = (n?: string) => FILTERS.find((f) => f.name === n) ?? FILTERS[0];

export function ratioValue(r: Ratio, natural?: number): number {
  switch (r) {
    case "1:1":
      return 1;
    case "4:5":
      return 4 / 5;
    case "3:4":
      return 3 / 4;
    case "16:9":
      return 16 / 9;
    default:
      // Instagram limits feed posts to between 1.91:1 and 4:5, even at "Original".
      return Math.max(4 / 5, Math.min(1.91, natural ?? 4 / 5));
  }
}

export function resolveRatio(mode: RatioMode | undefined, edit?: PhotoEdit, firstEdit?: PhotoEdit): Ratio {
  if (mode === "mix") return edit?.ratio ?? "4:5";
  if (!mode) return "4:5";
  void firstEdit;
  return mode;
}

function adjustCss(e?: PhotoEdit): string {
  const a = e?.adj ?? {};
  const v = (k: AdjKey) => a[k] ?? 0;
  const brightness = 1 + v("brightness") / 250 + v("lux") / 900 + v("highlights") / 900 + v("shadows") / 600;
  const contrast = 1 + v("contrast") / 200 + v("structure") / 350 + v("sharpen") / 500 + v("lux") / 300 - v("fade") / 400 - v("shadows") / 900;
  const saturate = 1 + v("saturation") / 100 + v("lux") / 500;
  const sepia = Math.max(0, v("warmth")) / 300;
  const hue = Math.min(0, v("warmth")) / 8;
  const parts = [`brightness(${brightness.toFixed(3)})`, `contrast(${contrast.toFixed(3)})`, `saturate(${Math.max(0, saturate).toFixed(3)})`];
  if (sepia) parts.push(`sepia(${sepia.toFixed(3)})`);
  if (hue) parts.push(`hue-rotate(${hue.toFixed(1)}deg)`);
  return parts.join(" ");
}

/* ---------- a photo with its InSync edits applied ---------- */

export function EditedPhoto({
  photo,
  edit,
  ratio,
  fill,
  onNatural,
  className,
}: {
  photo: PhotoLike | null;
  edit?: PhotoEdit;
  ratio?: Ratio;
  fill?: boolean; // fill the parent box instead of setting an aspect ratio
  onNatural?: (r: number) => void;
  className?: string;
}) {
  const [natural, setNatural] = useState<number | undefined>(undefined);
  const r = ratio ?? "4:5";
  const ar = ratioValue(r, natural);
  const f = filterByName(edit?.filter);
  const strength = (edit?.strength ?? 100) / 100;
  const zoom = edit?.zoom ?? 1;
  const rot = edit?.rotate ?? 0;
  const rotFill = 1 + (Math.abs(rot) / 45) * 0.5;
  const pos = `${edit?.x ?? 50}% ${edit?.y ?? 50}%`;
  const imgStyle: CSSProperties = {
    objectPosition: pos,
    transformOrigin: pos,
    transform: `scale(${(zoom * rotFill).toFixed(3)}) rotate(${rot}deg)`,
  };
  const base = adjustCss(edit);
  const vignette = Math.min(100, (edit?.adj?.vignette ?? 0) + (f.vignette ?? 0) * strength);
  const fade = edit?.adj?.fade ?? 0;
  const warmth = edit?.adj?.warmth ?? 0;
  const style: CSSProperties = fill ? {} : { aspectRatio: String(ar) };

  return (
    <span className={`${s.photo} ${fill ? s.photoFill : ""} ${className ?? ""}`} style={style}>
      {photo?.url ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photo.url}
            alt={edit?.alt || photo.name}
            draggable={false}
            className={s.photoImg}
            style={{ ...imgStyle, filter: base }}
            onLoad={(e) => {
              const im = e.currentTarget;
              if (im.naturalWidth && im.naturalHeight) {
                const n = im.naturalWidth / im.naturalHeight;
                setNatural(n);
                onNatural?.(n);
              }
            }}
          />
          {f.css && (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img src={photo.url} alt="" aria-hidden="true" draggable={false} className={s.photoImg} style={{ ...imgStyle, filter: `${base} ${f.css}`, opacity: strength }} />
          )}
        </>
      ) : (
        <span className={s.photoBlank} style={{ "--t": photo?.tone ?? 40 } as CSSProperties} />
      )}
      {f.overlay && <i className={s.layer} style={{ background: f.overlay.color, mixBlendMode: f.overlay.blend, opacity: f.overlay.opacity * strength }} />}
      {warmth !== 0 && <i className={s.layer} style={{ background: warmth > 0 ? "#FF9A3C" : "#3C8DFF", mixBlendMode: "soft-light", opacity: Math.abs(warmth) / 180 }} />}
      {edit?.tint && <i className={s.layer} style={{ background: edit.tint, mixBlendMode: "soft-light", opacity: 0.45 }} />}
      {fade > 0 && <i className={s.layer} style={{ background: "#7a7a7a", mixBlendMode: "lighten", opacity: fade / 260 }} />}
      {edit?.tiltShift === "radial" && <i className={`${s.layer} ${s.tiltRadial}`} />}
      {edit?.tiltShift === "linear" && <i className={`${s.layer} ${s.tiltLinear}`} />}
      {vignette > 0 && <i className={s.layer} style={{ background: `radial-gradient(ellipse at center, transparent 45%, rgba(0,0,0,${(vignette / 100) * 0.8}) 100%)` }} />}
    </span>
  );
}

/* ---------- Edit step: crop, ratio, filters, adjust ---------- */

// The six sliders Instagram shows on desktop, in its order. The rest sit under "More".
const MAIN_ADJ: AdjKey[] = ["brightness", "contrast", "fade", "saturation", "warmth", "vignette"];

function Glyph({ d }: { d: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export function EditStep({
  slides,
  ratioMode,
  edits,
  onCommit,
}: {
  slides: PhotoLike[];
  ratioMode: RatioMode;
  edits: Record<string, PhotoEdit>;
  onCommit: (next: { ratio: RatioMode; edits: Record<string, PhotoEdit> }) => void;
}) {
  // Sliders move a lot. Keep a local copy and only sync to the team when the
  // person pauses, so every tick doesn't send the whole board over the wire.
  const [local, setLocal] = useState({ ratio: ratioMode, edits });
  const [current, setCurrent] = useState(0);
  const [tab, setTab] = useState<"filters" | "adjust">("filters");
  const [pop, setPop] = useState<null | "ratio" | "zoom" | "photos">(null);
  const [dragging, setDragging] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragStart = useRef<{ px: number; py: number; x: number; y: number; w: number; h: number } | null>(null);

  const commitSoon = (next: typeof local) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => onCommit(next), 350);
  };
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const idx = Math.min(current, Math.max(0, slides.length - 1));
  const photo = slides[idx] ?? null;
  const edit = (photo && local.edits[photo.id]) || {};
  const ratio = resolveRatio(local.ratio, edit);

  const update = (fn: (prev: typeof local) => typeof local) => {
    setLocal((prev) => {
      const next = fn(prev);
      commitSoon(next);
      return next;
    });
  };
  const setEdit = (patch: Partial<PhotoEdit>, all = false) => {
    if (!photo) return;
    update((prev) => {
      const nextEdits = { ...prev.edits };
      const ids = all ? slides.map((p) => p.id) : [photo.id];
      for (const id of ids) nextEdits[id] = { ...(nextEdits[id] ?? {}), ...patch };
      return { ...prev, edits: nextEdits };
    });
  };
  const setAdj = (k: AdjKey, val: number) => setEdit({ adj: { ...(edit.adj ?? {}), [k]: val } });
  const setRatio = (r: RatioMode) => {
    if (r === "mix") update((prev) => ({ ...prev, ratio: "mix" }));
    else if (local.ratio === "mix") setEdit({ ratio: r });
    else update((prev) => ({ ...prev, ratio: r }));
  };
  const shownRatio: RatioMode = local.ratio === "mix" ? edit.ratio ?? "4:5" : local.ratio;

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!photo) return;
    const r = e.currentTarget.getBoundingClientRect();
    dragStart.current = { px: e.clientX, py: e.clientY, x: edit.x ?? 50, y: edit.y ?? 50, w: r.width, h: r.height };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragStart.current;
    if (!d) return;
    const z = edit.zoom ?? 1;
    const k = 100 / z;
    const x = Math.max(0, Math.min(100, d.x - ((e.clientX - d.px) / d.w) * k));
    const y = Math.max(0, Math.min(100, d.y - ((e.clientY - d.py) / d.h) * k));
    setEdit({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 });
  };
  const onPointerUp = () => {
    dragStart.current = null;
    setDragging(false);
  };

  const adjSlider = (key: AdjKey) => {
    const a = ADJUSTMENTS.find((x) => x.key === key)!;
    const val = edit.adj?.[a.key] ?? 0;
    return (
      <label key={a.key} className={`${s.slider} ${val !== 0 ? s.sliderSet : ""}`}>
        <span>{a.label}</span>
        <span className={s.sliderRow}>
          <input type="range" min={a.min} max={a.max} value={val} onChange={(e) => setAdj(a.key, Number(e.target.value))} onDoubleClick={() => setAdj(a.key, 0)} />
          <b>{val}</b>
        </span>
      </label>
    );
  };

  if (!photo) {
    return (
      <div className={s.editEmpty}>
        <p>Add photos to the carousel first, then come back here to crop and edit them.</p>
      </div>
    );
  }

  const f = filterByName(edit.filter);

  return (
    <div className={s.editor}>
      <section className={s.canvasCol} aria-label="Photo preview">
        <div className={s.canvasStage}>
          <div
            className={`${s.canvasFrame} ${dragging ? s.canvasDragging : ""}`}
            style={{ aspectRatio: String(ratioValue(ratio)) }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            title="Drag to reposition"
          >
            <EditedPhoto photo={photo} edit={edit} ratio={ratio} fill />
            <span className={s.thirds} aria-hidden="true" />
          </div>
          <div className={s.cropTools}>
            {pop === "ratio" && (
              <div className={s.cropMenu} role="radiogroup" aria-label="Aspect ratio">
                {RATIOS.map((r) => {
                  const on = r.id === "mix" ? local.ratio === "mix" : shownRatio === r.id;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      className={on ? s.cropMenuOn : ""}
                      onClick={() => setRatio(r.id)}
                    >
                      <span>{r.label}</span>
                      {r.id === "original" ? (
                        <Glyph d="M4 5h16v14H4zM4 15l5-5 4 4 3-3 4 4" />
                      ) : r.id === "mix" ? (
                        <Glyph d="M4 5h7v14H4zM14 5h6v6h-6zM14 14h6v5h-6z" />
                      ) : (
                        <i className={s.ratioIcon} style={{ aspectRatio: String(ratioValue(r.id as Ratio)) }} />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
            {pop === "zoom" && (
              <div className={s.zoomPop}>
                <input type="range" min={1} max={3} step={0.01} value={edit.zoom ?? 1} onChange={(e) => setEdit({ zoom: Number(e.target.value) })} aria-label="Zoom" />
              </div>
            )}
            <button type="button" className={`${s.cropBtn} ${pop === "ratio" ? s.cropBtnOn : ""}`} onClick={() => setPop(pop === "ratio" ? null : "ratio")} aria-label="Select crop" title="Select crop">
              <Glyph d="M7 3v14h14M3 7h14v14" />
            </button>
            <button type="button" className={`${s.cropBtn} ${pop === "zoom" ? s.cropBtnOn : ""}`} onClick={() => setPop(pop === "zoom" ? null : "zoom")} aria-label="Zoom" title="Zoom">
              <Glyph d="M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM20 20l-4.8-4.8M10.5 7.5v6M7.5 10.5h6" />
            </button>
          </div>
          <div className={s.photoTools}>
            {pop === "photos" && (
            <div className={s.strip} aria-label="Photos in this post">
              {slides.map((p, i) => (
                <button key={p.id} type="button" className={`${s.stripItem} ${i === idx ? s.stripOn : ""}`} onClick={() => setCurrent(i)} aria-label={`Edit photo ${i + 1}`} aria-current={i === idx}>
                  <EditedPhoto photo={p} edit={local.edits[p.id]} ratio="1:1" />
                  <span>{i + 1}</span>
                </button>
              ))}
            </div>
            )}
            <button type="button" className={`${s.cropBtn} ${pop === "photos" ? s.cropBtnOn : ""}`} onClick={() => setPop(pop === "photos" ? null : "photos")} aria-label="Open media gallery" title="Photos in this post">
              <Glyph d="M8 3h13v13H8zM3 8v13h13" />
            </button>
          </div>
          {slides.length > 1 && (
            <>
              <button type="button" className={`${s.navBtn} ${s.navL}`} disabled={idx === 0} onClick={() => setCurrent(idx - 1)} aria-label="Previous photo">
                <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
              </button>
              <button type="button" className={`${s.navBtn} ${s.navR}`} disabled={idx === slides.length - 1} onClick={() => setCurrent(idx + 1)} aria-label="Next photo">
                <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
              </button>
            </>
          )}
        </div>

      </section>

      <aside className={s.toolsCol} aria-label="Edit tools">
        <div className={s.tabs} role="tablist">
          <button type="button" role="tab" aria-selected={tab === "filters"} className={tab === "filters" ? s.tabOn : ""} onClick={() => setTab("filters")}>
            Filters
          </button>
          <button type="button" role="tab" aria-selected={tab === "adjust"} className={tab === "adjust" ? s.tabOn : ""} onClick={() => setTab("adjust")}>
            Adjustments
          </button>
        </div>

        {tab === "filters" ? (
          <>
            <div className={s.filterGrid}>
              {FILTERS.map((flt) => {
                const on = (edit.filter ?? "Normal") === flt.name;
                return (
                  <button key={flt.name} type="button" className={`${s.filterItem} ${on ? s.filterOn : ""}`} onClick={() => setEdit({ filter: flt.name, strength: on ? edit.strength : 100 })} aria-pressed={on}>
                    <span className={s.filterName}>{flt.name}</span>
                    <EditedPhoto photo={photo} edit={{ filter: flt.name, x: edit.x, y: edit.y }} ratio="1:1" />
                  </button>
                );
              })}
            </div>
            {f.name !== "Normal" && (
              <label className={s.slider}>
                <span>
                  {f.name} strength <b>{edit.strength ?? 100}</b>
                </span>
                <input type="range" min={0} max={100} value={edit.strength ?? 100} onChange={(e) => setEdit({ strength: Number(e.target.value) })} />
              </label>
            )}
            <button type="button" className={s.linkBtn} onClick={() => setEdit({ filter: edit.filter ?? "Normal", strength: edit.strength ?? 100 }, true)}>
              Use {f.name} on every photo
            </button>
          </>
        ) : (
          <div className={s.adjList}>
            {MAIN_ADJ.map((key) => adjSlider(key))}
            <details className={s.moreAdj}>
              <summary>More</summary>
              <label className={s.slider}>
                <span>Straighten</span>
                <span className={s.sliderRow}>
                  <input type="range" min={-45} max={45} step={0.5} value={edit.rotate ?? 0} onChange={(e) => setEdit({ rotate: Number(e.target.value) })} onDoubleClick={() => setEdit({ rotate: 0 })} />
                  <b>{edit.rotate ?? 0}°</b>
                </span>
              </label>
              {ADJUSTMENTS.filter((a) => !MAIN_ADJ.includes(a.key)).map((a) => adjSlider(a.key))}
            <div className={s.slider}>
              <span>Color</span>
              <div className={s.tints}>
                <button type="button" className={`${s.tint} ${s.tintNone} ${!edit.tint ? s.tintOn : ""}`} onClick={() => setEdit({ tint: null })} aria-label="No color">
                  ⌀
                </button>
                {TINTS.map((t) => (
                  <button key={t} type="button" className={`${s.tint} ${edit.tint === t ? s.tintOn : ""}`} style={{ background: t }} onClick={() => setEdit({ tint: t })} aria-label={`Tint ${t}`} />
                ))}
              </div>
            </div>
            <div className={s.slider}>
              <span>Tilt shift</span>
              <div className={s.seg}>
                {(["off", "radial", "linear"] as const).map((t) => (
                  <button key={t} type="button" className={(edit.tiltShift ?? "off") === t ? s.segOn : ""} onClick={() => setEdit({ tiltShift: t })}>
                    {t === "off" ? "Off" : t === "radial" ? "Radial" : "Linear"}
                  </button>
                ))}
              </div>
            </div>
            </details>
            <button
              type="button"
              className={s.linkBtn}
              onClick={() => setEdit({ adj: {}, rotate: 0, tint: null, tiltShift: "off" })}
            >
              Reset edits on this photo
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}

/* ---------- Instagram-style horizontal strip for the Details step ---------- */

export function PhotoStrip({ slides, ratioMode, edits }: { slides: PhotoLike[]; ratioMode: RatioMode; edits: Record<string, PhotoEdit> }) {
  // Swipes one photo at a time, like the post will on Instagram. The frame
  // takes the first photo's size, the way Instagram sizes a carousel.
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const frame = resolveRatio(ratioMode, edits[slides[0]?.id ?? ""]);
  const go = (i: number) => {
    const el = ref.current;
    if (!el) return;
    const n = Math.max(0, Math.min(slides.length - 1, i));
    el.scrollTo({ left: n * el.clientWidth, behavior: "smooth" });
  };
  return (
    <div className={s.swipe}>
      <div
        ref={ref}
        className={s.swipeTrack}
        style={{ aspectRatio: String(ratioValue(frame)) }}
        onScroll={(e) => {
          const el = e.currentTarget;
          setAt(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
        }}
        tabIndex={0}
        aria-label="Photos in this post"
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") go(at + 1);
          if (e.key === "ArrowLeft") go(at - 1);
        }}
      >
        {slides.map((p) => (
          <div key={p.id} className={s.swipeSlide}>
            <EditedPhoto photo={p} edit={edits[p.id]} ratio={resolveRatio(ratioMode, edits[p.id])} />
          </div>
        ))}
      </div>
      {slides.length > 1 && (
        <>
          <span className={s.swipeCount}>
            {at + 1}/{slides.length}
          </span>
          <button
            type="button"
            className={`${s.navBtn} ${s.navL}`}
            disabled={at === 0}
            onClick={(e) => {
              e.stopPropagation();
              go(at - 1);
            }}
            aria-label="Previous photo"
          >
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
          </button>
          <button
            type="button"
            className={`${s.navBtn} ${s.navR}`}
            disabled={at === slides.length - 1}
            onClick={(e) => {
              e.stopPropagation();
              go(at + 1);
            }}
            aria-label="Next photo"
          >
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
          </button>
          <div className={s.swipeDots} aria-hidden="true">
            {slides.map((p, i) => (
              <i key={p.id} className={i === at ? s.dotOn : ""} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/* ---------- Feed planner (the Instagram button) ---------- */

export interface FeedTile {
  id: string;
  kind: "draft" | "posted" | "past";
  name: string;
  photo: PhotoLike | null;
  edit?: PhotoEdit;
  count: number;
  ready?: boolean;
}

export function FeedPlanner({
  handle,
  accounts,
  onPickAccount,
  displayName,
  color,
  queue,
  posted,
  onReorder,
  onOpenDraft,
  onClose,
  onManageAccounts,
}: {
  handle: string;
  accounts: string[];
  onPickAccount: (h: string) => void;
  displayName: string;
  color: string;
  queue: FeedTile[];
  posted: FeedTile[];
  onReorder: (ids: string[]) => void;
  onOpenDraft: (id: string) => void;
  onClose: () => void;
  onManageAccounts: () => void;
}) {
  const [order, setOrder] = useState(queue.map((t) => t.id));
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const byId = new Map(queue.map((t) => [t.id, t]));
  // Keep any drafts that appeared after the planner opened.
  const ids = [...order.filter((id) => byId.has(id)), ...queue.map((t) => t.id).filter((id) => !order.includes(id))];
  const planned = ids.map((id) => byId.get(id)!).filter(Boolean);
  // Instagram shows the newest post first, so the first one to go out ends
  // up lowest in the upcoming block.
  const gridUpcoming = [...planned].reverse();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const move = (from: string, to: string) => {
    if (from === to) return;
    const next = ids.filter((x) => x !== from);
    next.splice(next.indexOf(to), 0, from);
    setOrder(next);
    onReorder(next);
  };
  const ord = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;
  const [acctOpen, setAcctOpen] = useState(false);
  const user = handle.replace(/^@/, "");

  return (
    <div className={s.feedOverlay} onClick={onClose}>
      <button type="button" className={s.feedClose} onClick={onClose} aria-label="Close feed preview">
        <Glyph d="M6 6l12 12M18 6L6 18" />
      </button>
      <p className={s.feedTip}>Drag the outlined drafts to plan what posts first</p>
      <div className={s.phone} role="dialog" aria-modal="true" aria-label="Instagram feed preview" onClick={(e) => e.stopPropagation()}>
        <div className={s.phoneScroll}>
          <div className={s.igBar}>
            <button type="button" className={s.igHandle} onClick={() => setAcctOpen((o) => !o)} aria-expanded={acctOpen}>
              {user}
              <Glyph d="M7 10l5 5 5-5" />
            </button>
            <span className={s.igBarIcons}>
              <Glyph d="M12 5v14M5 12h14" />
              <Glyph d="M4 7h16M4 12h16M4 17h16" />
            </span>
            {acctOpen && (
              <div className={s.igAcctMenu}>
                {accounts.map((a) => (
                  <button
                    key={a}
                    type="button"
                    className={a === handle ? s.igAcctOn : ""}
                    onClick={() => {
                      onPickAccount(a);
                      setAcctOpen(false);
                    }}
                  >
                    {a.replace(/^@/, "")}
                  </button>
                ))}
                <button type="button" onClick={onManageAccounts}>
                  Manage linked accounts
                </button>
              </div>
            )}
          </div>

          <div className={s.igProfile}>
            <span className={s.profileAv} style={{ "--c": color, "--cf": /^#(b3dec1|e5fcf5|fefffe)$/i.test(color) ? "#37023c" : "#fff" } as CSSProperties}>
              {displayName.slice(0, 1)}
            </span>
            <div className={s.igStats}>
              <span>
                <strong>{posted.length}</strong>posts
              </span>
              <span>
                <strong>12.4k</strong>followers
              </span>
              <span>
                <strong>318</strong>following
              </span>
            </div>
          </div>
          <b className={s.igName}>{displayName}</b>
          <div className={s.igBtns}>
            <span>Edit profile</span>
            <span>Share profile</span>
          </div>

          <div className={s.igTabs}>
            <span className={s.igTabOn}>
              <Glyph d="M4 4h16v16H4zM4 9.3h16M4 14.6h16M9.3 4v16M14.6 4v16" />
            </span>
            <span>
              <Glyph d="M4 4h16v16H4zM4 9h16M9 4l3 5M15 4l3 5M10 12.5v5l4.5-2.5z" />
            </span>
            <span>
              <Glyph d="M4 4h16v16H4zM12 8.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM8 17c.8-2 2.3-3 4-3s3.2 1 4 3" />
            </span>
          </div>

          <div className={s.feedGrid}>
            {gridUpcoming.map((t) => {
              const n = ids.indexOf(t.id) + 1;
              return (
                <button
                  key={t.id}
                  type="button"
                  className={`${s.tile} ${s.tileDraft} ${overId === t.id ? s.tileOver : ""} ${dragId === t.id ? s.tileDragging : ""}`}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData("text/plain", t.id);
                    setDragId(t.id);
                  }}
                  onDragEnd={() => {
                    setDragId(null);
                    setOverId(null);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setOverId(t.id);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const from = e.dataTransfer.getData("text/plain");
                    setOverId(null);
                    if (from) move(from, t.id);
                  }}
                  onDoubleClick={() => onOpenDraft(t.id)}
                  title={`${t.name}: posts ${ord(n)}. Drag to reorder, double-click to open.`}
                >
                  <EditedPhoto photo={t.photo} edit={t.edit} ratio="3:4" fill />
                  <span className={s.tileBadge}>{ord(n)}</span>
                  {t.count > 1 && (
                    <span className={s.tileMulti}>
                      <Glyph d="M8 3h13v13H8zM3 8v13h13" />
                    </span>
                  )}
                </button>
              );
            })}
            {posted.map((t) => (
              <span key={t.id} className={s.tile} title={t.name}>
                <EditedPhoto photo={t.photo} edit={t.edit} ratio="3:4" fill />
                {t.count > 1 && (
                  <span className={s.tileMulti}>
                    <Glyph d="M8 3h13v13H8zM3 8v13h13" />
                  </span>
                )}
              </span>
            ))}
          </div>
        </div>
        <nav className={s.igNav} aria-hidden="true">
          <Glyph d="M4 11l8-7 8 7v9h-5v-6H9v6H4z" />
          <Glyph d="M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM20 20l-4.8-4.8" />
          <Glyph d="M4 4h16v16H4zM12 8v8M8 12h8" />
          <Glyph d="M4 4h16v16H4zM4 9h16M10 12.5v5l4.5-2.5z" />
          <span className={s.igNavAv} style={{ "--c": color } as CSSProperties} />
        </nav>
      </div>
    </div>
  );
}

/* ---------- Publishing moment ---------- */

export function PublishModal({ handle, count, onDone }: { handle: string; count: number; onDone: () => void }) {
  const steps = [
    count > 1 ? `Uploading ${count} photos` : "Uploading your photo",
    count > 1 ? "Building the carousel" : "Preparing the post",
    `Publishing to ${handle}`,
  ];
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (at >= steps.length) return;
    const t = setTimeout(() => setAt((n) => n + 1), at === 0 ? 1100 : 800);
    return () => clearTimeout(t);
  }, [at, steps.length]);
  const done = at >= steps.length;

  return (
    <div className={s.feedOverlay}>
      <div className={s.publish} role="alertdialog" aria-modal="true" aria-live="polite" aria-label="Posting to Instagram">
        <span className={`${s.publishRing} ${done ? s.publishDone : ""}`} aria-hidden="true">
          {done ? "✓" : ""}
        </span>
        <h2>{done ? <>Live on <em>Instagram</em></> : "Posting…"}</h2>
        <ol className={s.publishSteps}>
          {steps.map((t, i) => (
            <li key={t} className={i < at ? s.pDone : i === at ? s.pNow : ""}>
              {t}
            </li>
          ))}
        </ol>
        {done && (
          <button type="button" className={s.primaryBtn} onClick={onDone} autoFocus>
            Back to drafts
          </button>
        )}
        <p className={s.protoNote}>Prototype: this shows how posting works. Nothing is sent to Instagram.</p>
      </div>
    </div>
  );
}

/* ---------- Connect Instagram (onboarding and groups) ---------- */

export function ConnectInstagram({
  onConnect,
  onCancel,
  intro,
}: {
  onConnect: (handle: string) => void;
  onCancel: () => void;
  intro?: string;
}) {
  const [stage, setStage] = useState<"ask" | "allow" | "working">("ask");
  const [handle, setHandle] = useState("");
  const clean = handle.trim().replace(/^@/, "").replace(/\s+/g, "");

  useEffect(() => {
    if (stage !== "working") return;
    const t = setTimeout(() => onConnect(`@${clean}`), 1300);
    return () => clearTimeout(t);
  }, [stage, clean, onConnect]);

  if (stage === "ask")
    return (
      <div className={s.connect}>
        <span className={s.igGlyph} aria-hidden="true" />
        <h2>
          Connect <em>Instagram</em>
        </h2>
        <p>{intro ?? "Link the account your team posts to. InSync uses it to show your real feed and to publish posts once they're approved."}</p>
        <ul className={s.connectNotes}>
          <li>Works with Business and Creator accounts</li>
          <li>Personal accounts need to switch to a professional account first</li>
        </ul>
        <button type="button" className={s.igBtn} onClick={() => setStage("allow")}>
          Continue with Instagram
        </button>
        <button type="button" className={s.linkBtn} onClick={onCancel}>
          Not now
        </button>
      </div>
    );

  return (
    <form
      className={s.connect}
      onSubmit={(e) => {
        e.preventDefault();
        if (clean) setStage("working");
      }}
    >
      <span className={s.igGlyph} aria-hidden="true" />
      <h2>
        Allow InSync to use <em>{clean ? `@${clean}` : "your account"}</em>?
      </h2>
      <label className={s.connectField}>
        <span>Instagram account</span>
        <input value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="@yourbrand" autoFocus disabled={stage === "working"} />
      </label>
      <ul className={s.perms}>
        <li>See your profile and posts</li>
        <li>Publish posts your team approves</li>
        <li>See likes and comments on those posts</li>
      </ul>
      <button type="submit" className={s.igBtn} disabled={!clean || stage === "working"}>
        {stage === "working" ? "Connecting…" : "Allow"}
      </button>
      <button type="button" className={s.linkBtn} onClick={() => setStage("ask")} disabled={stage === "working"}>
        Back
      </button>
      <p className={s.protoNote}>Prototype: no Instagram password is asked for and nothing connects to a real account.</p>
    </form>
  );
}

/* ---------- logo ---------- */

// InSync logo from Perry's Figma (Dec 2): a four-lobed mark with a ring and
// a dot on a stem cut out of it, plus the "Insync" wordmark set in the UI face.
export function LogoMark({ size = 40, color = "currentColor" }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" className={s.logoMark}>
      <defs>
        <mask id="insync-cut">
          <rect width="100" height="100" fill="#fff" />
          <circle cx="45" cy="55" r="15.5" fill="none" stroke="#000" strokeWidth="3.6" />
          <path d="M55.5 44.5L64 36" stroke="#000" strokeWidth="3.6" strokeLinecap="round" />
          <circle cx="67.5" cy="32.5" r="6" fill="#000" />
        </mask>
      </defs>
      <g fill={color} mask="url(#insync-cut)">
        <circle cx="26" cy="26" r="24" />
        <circle cx="74" cy="26" r="24" />
        <circle cx="26" cy="74" r="24" />
        <circle cx="74" cy="74" r="24" />
        <circle cx="50" cy="50" r="36" />
      </g>
    </svg>
  );
}

export function Logo({ variant = "mark", height = 34 }: { variant?: "mark" | "wordmark" | "pill" | "badge"; height?: number }) {
  if (variant === "wordmark") {
    return (
      <span className={s.wordmark} style={{ fontSize: height }} aria-label="Insync">
        Insync
      </span>
    );
  }
  return (
    <span className={s.logo} role="img" aria-label="Insync">
      <LogoMark size={height} />
    </span>
  );
}
