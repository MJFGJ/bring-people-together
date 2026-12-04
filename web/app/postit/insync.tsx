"use client";

// InSync: the Instagram-style pieces of the post flow (crop, ratios, filters,
// adjustments), the feed planner behind the Instagram button, and the
// simulated Instagram connect / publish moments. Kept out of page.tsx so the
// main file stays about data and flow.

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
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

export function PhotoStrip({
  slides,
  ratioMode,
  edits,
  onPhotoClick,
  overlay,
}: {
  slides: PhotoLike[];
  ratioMode: RatioMode;
  edits: Record<string, PhotoEdit>;
  /** click on a photo, with the spot as fractions (0–1) of the slide */
  onPhotoClick?: (photoId: string, x: number, y: number) => void;
  /** extra layer drawn over a photo, positioned against the slide (e.g. tags) */
  overlay?: (photoId: string) => ReactNode;
}) {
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
          <div
            key={p.id}
            className={s.swipeSlide}
            onClick={
              onPhotoClick
                ? (e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    onPhotoClick(p.id, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
                  }
                : undefined
            }
          >
            <EditedPhoto photo={p} edit={edits[p.id]} ratio={resolveRatio(ratioMode, edits[p.id])} />
            {overlay?.(p.id)}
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

// InSync logo mark, exported directly from Figma (node 49:754).
export function LogoMark({ size = 40, color = "currentColor" }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 86 86" fill="none" aria-hidden="true" className={s.logoMark}>
      <path
        fill={color}
        d="M86 66.1217C86 65.8252 86 65.5288 85.9651 65.2324C85.9651 65.1103 85.9651 65.0057 85.9477 64.8836C85.9303 64.6569 85.9128 64.4128 85.8954 64.1861C85.8779 64.0466 85.8605 63.9246 85.8431 63.7851C85.8082 63.5758 85.7908 63.3666 85.7559 63.1573C85.7384 63.0353 85.7036 62.8958 85.6861 62.7737C85.6338 62.5645 85.5989 62.3552 85.5641 62.146C85.5292 62.0239 85.4943 61.9019 85.4769 61.7624C85.4246 61.5706 85.3723 61.3613 85.32 61.1521C85.2851 61.03 85.2502 60.9079 85.2153 60.8033C85.163 60.5941 85.0933 60.3848 85.0235 60.1756C84.9886 60.071 84.9538 59.9489 84.9189 59.8443C84.8492 59.635 84.7794 59.4258 84.6922 59.234C84.6573 59.1119 84.605 59.0073 84.5702 58.9027C84.483 58.7109 84.3958 58.5016 84.3086 58.2924C84.2563 58.2052 84.2214 58.1006 84.1691 57.9959C84.0819 57.8041 83.9773 57.5949 83.8727 57.3856C83.8378 57.2985 83.7855 57.2113 83.7332 57.1241C83.6286 56.9148 83.5239 56.7056 83.4019 56.5138C83.3496 56.4266 83.2972 56.3394 83.2624 56.2697C83.1403 56.0604 83.0182 55.8512 82.8788 55.6594C82.8264 55.5722 82.7916 55.5024 82.7393 55.4327C82.5998 55.2234 82.4603 55.0316 82.3208 54.8224C82.2685 54.7526 82.2161 54.7003 82.1813 54.6306C82.0243 54.4213 81.8848 54.2295 81.7279 54.0377C81.6756 53.968 81.6233 53.9157 81.571 53.8459C81.414 53.6541 81.2571 53.4623 81.0827 53.2705C81.0304 53.2182 80.9781 53.1659 80.9432 53.1135C80.7689 52.9217 80.577 52.7299 80.4027 52.5381C80.3504 52.4858 80.3155 52.4335 80.2632 52.3986C80.0714 52.2068 79.8796 52.015 79.6878 51.8406C79.6878 51.8406 79.6703 51.8058 79.6529 51.8058C77.1768 49.5215 75.747 46.3479 75.747 43C75.747 39.6521 77.1594 36.4785 79.618 34.2291C83.2624 30.8812 85.6338 26.1732 85.9477 20.9246C85.9477 20.8723 85.9651 20.82 85.9651 20.7676C85.9651 20.7328 85.9651 20.6805 85.9651 20.6456C85.9651 20.4886 85.9826 20.3143 85.9826 20.1573C85.9826 19.9655 85.9826 19.7737 85.9826 19.5819C85.9826 19.5296 85.9826 19.4773 85.9826 19.4424C85.9826 19.3901 85.9826 19.3378 85.9826 19.3029C85.7908 9.60787 78.6067 1.63909 69.2778 0.226683C69.2429 0.226683 69.208 0.226683 69.1732 0.226683C68.5803 0.12206 67.9874 0.0697486 67.3771 0.0348743C67.3771 0.0348743 67.3597 0.0348743 67.3423 0.0348743C67.0807 0.0174371 66.8366 0.0174371 66.575 0C66.4878 0 66.3832 0 66.296 0C66.2612 0 66.2263 0 66.1914 0C65.8775 0 65.5462 0 65.2324 0.0348743C65.1277 0.0348743 65.0231 0.0348743 64.9185 0.0523114C64.6744 0.0523114 64.4303 0.0871857 64.1861 0.104623C64.0641 0.12206 63.942 0.139497 63.8025 0.156934C63.5933 0.191809 63.3666 0.209246 63.1573 0.24412C63.0353 0.261557 62.9132 0.296431 62.7737 0.313869C62.5645 0.348743 62.3552 0.383617 62.146 0.435929C62.0239 0.470803 61.9019 0.48824 61.7798 0.523114C61.5706 0.575426 61.3613 0.627737 61.1521 0.680049C61.03 0.714923 60.9254 0.749797 60.8033 0.784672C60.5941 0.836983 60.3848 0.906732 60.1756 0.959043C60.071 1.01135 59.9489 1.04623 59.8443 1.0811C59.635 1.15085 59.4258 1.2206 59.234 1.30779C59.1119 1.34266 59.0247 1.39497 58.9201 1.42985C58.7109 1.51703 58.5016 1.60422 58.2924 1.6914C58.2052 1.72628 58.1006 1.77859 58.0134 1.8309C57.8041 1.91809 57.5949 2.02271 57.3856 2.12733C57.2985 2.16221 57.2113 2.21452 57.1241 2.26683C56.9148 2.37145 56.7056 2.47607 56.5138 2.59813C56.4266 2.65045 56.3394 2.68532 56.2697 2.73763C56.0604 2.85969 55.8512 2.98175 55.6594 3.12125C55.5722 3.15612 55.5024 3.20843 55.4327 3.26075C55.2234 3.40024 55.0316 3.53974 54.8224 3.67924C54.7526 3.73155 54.7003 3.76642 54.6306 3.81874C54.4213 3.97567 54.2295 4.11517 54.0377 4.2721C53.968 4.32441 53.9157 4.37672 53.8459 4.42903C53.6541 4.58597 53.4623 4.7429 53.2705 4.91727C53.2182 4.96959 53.1659 5.0219 53.1135 5.05677C52.9217 5.23114 52.7299 5.40552 52.5381 5.59732C52.4858 5.64964 52.4335 5.68451 52.3986 5.73682C52.2068 5.92863 52.015 6.12044 51.8406 6.31225C51.8406 6.31225 51.8058 6.32968 51.8058 6.34712C49.5215 8.8232 46.3479 10.253 43 10.253C39.6521 10.253 36.4785 8.84063 34.2291 6.382C30.8812 2.73763 26.1906 0.36618 20.9246 0.0523114C20.8723 0.0523114 20.82 0.0348743 20.7676 0.0348743C20.7328 0.0348743 20.6805 0.0348743 20.6456 0.0348743C20.4886 0.0174371 20.3143 0.0174371 20.1573 0.0174371C19.9655 0.0174371 19.7737 0.0174371 19.5819 0.0174371C19.5296 0.0174371 19.4773 0.0174371 19.4424 0.0174371C19.3901 0.0174371 19.3378 0.0174371 19.3029 0.0174371C9.60787 0.209246 1.63909 7.39335 0.226683 16.7222C0.226683 16.7571 0.226683 16.792 0.226683 16.8268C0.12206 17.4197 0.0697486 18.0126 0.0348743 18.6229C0.0348743 18.6229 0.0348743 18.6229 0.0348743 18.6403C0.0348743 18.6403 0.0348743 18.6403 0.0348743 18.6577C0.0174371 18.9019 0.0174371 19.1634 0 19.4075C0 19.5122 0 19.6168 0 19.704C0 19.7388 0 19.7737 0 19.8086C0 20.1225 0 20.4538 0.0348743 20.7676C0.0348743 20.8723 0.0348743 20.9769 0.0523114 21.0815C0.0523114 21.3256 0.0871857 21.5697 0.104623 21.8139C0.12206 21.9359 0.139497 22.058 0.156934 22.1975C0.191809 22.4067 0.209246 22.6334 0.24412 22.8427C0.261557 22.9647 0.296431 23.0868 0.313869 23.2263C0.348743 23.4355 0.401054 23.6448 0.435929 23.854C0.470803 23.9761 0.48824 24.0981 0.523114 24.2202C0.575426 24.4294 0.627737 24.6387 0.680049 24.8479C0.714923 24.97 0.749797 25.0746 0.784672 25.1967C0.836983 25.4059 0.906732 25.6152 0.959043 25.8244C1.01135 25.929 1.04623 26.0337 1.0811 26.1557C1.15085 26.365 1.2206 26.5742 1.30779 26.766C1.34266 26.8706 1.39497 26.9753 1.42985 27.0799C1.51703 27.2891 1.60422 27.4984 1.6914 27.7076C1.72628 27.7948 1.77859 27.8994 1.8309 27.9866C1.91809 28.1959 2.02271 28.4051 2.12733 28.6144C2.16221 28.7015 2.21452 28.7887 2.26683 28.8759C2.37145 29.0852 2.47607 29.2944 2.59813 29.4862C2.65045 29.5734 2.68532 29.6606 2.73763 29.7303C2.85969 29.9396 2.98175 30.1488 3.12125 30.3406C3.15612 30.4278 3.20843 30.4976 3.26075 30.5673C3.40024 30.7766 3.53974 30.9684 3.67924 31.1776C3.73155 31.2474 3.76642 31.2997 3.81874 31.3694C3.97567 31.5787 4.11517 31.7705 4.2721 31.9623C4.32441 32.032 4.37672 32.0843 4.42903 32.1367C4.58597 32.3459 4.7429 32.5377 4.91727 32.7295C4.96959 32.7818 5.0219 32.8341 5.05677 32.8865C5.23114 33.0783 5.40552 33.2701 5.59732 33.4619C5.64964 33.5142 5.68451 33.5491 5.73682 33.6014C5.92863 33.7932 6.12044 33.985 6.31225 34.1594C6.31225 34.1594 6.32968 34.1942 6.34712 34.1942C8.8232 36.4785 10.253 39.6521 10.253 43C10.253 46.3479 8.84063 49.5215 6.382 51.7709C2.73763 55.1188 0.36618 59.8094 0.0523114 65.0754C0.0523114 65.1277 0.0348743 65.1801 0.0348743 65.2324C0.0348743 65.2672 0.0348743 65.3195 0.0348743 65.3544C0.0174371 65.5114 0.0174371 65.6857 0.0174371 65.8427C0.0174371 66.0345 0.0174371 66.2263 0.0174371 66.4181C0.0174371 66.4704 0.0174371 66.5053 0.0174371 66.5576C0.0174371 66.6099 0.0174371 66.6448 0.0174371 66.6971C0.209246 76.3921 7.39335 84.3609 16.7222 85.7733C16.7571 85.7733 16.792 85.7733 16.8094 85.7733C17.4197 85.8779 18.0126 85.9303 18.6229 85.9651C18.6229 85.9651 18.6229 85.9651 18.6403 85.9651C18.6403 85.9651 18.6403 85.9651 18.6577 85.9651C18.9949 85.9884 19.332 86 19.6691 86H19.704C19.7737 86 19.826 86 19.8783 86C20.1748 86 20.4712 86 20.7676 85.9651C20.8897 85.9651 20.9943 85.9651 21.1164 85.9477C21.3431 85.9303 21.5872 85.9128 21.8139 85.8954C21.9534 85.8779 22.0754 85.8605 22.2149 85.8431C22.4242 85.8082 22.6334 85.7908 22.8427 85.7559C22.9647 85.7384 23.1042 85.7036 23.2437 85.6861C23.4355 85.6338 23.6448 85.5989 23.854 85.5641C23.9761 85.5292 24.0981 85.4943 24.2376 85.4769C24.4294 85.4246 24.6387 85.3723 24.8479 85.32C24.97 85.2851 25.0921 85.2502 25.1967 85.2153C25.4059 85.163 25.6152 85.0933 25.8244 85.0235C25.929 84.9886 26.0511 84.9538 26.1557 84.9189C26.365 84.8492 26.5742 84.7794 26.766 84.6922C26.8881 84.6573 26.9927 84.605 27.0973 84.5702C27.2891 84.483 27.4984 84.3958 27.7076 84.3086C27.7948 84.2563 27.8994 84.2214 28.0041 84.1691C28.1959 84.0819 28.4051 83.9773 28.6144 83.8727C28.7015 83.8378 28.7887 83.7855 28.8759 83.7332C29.0852 83.6286 29.2944 83.5239 29.4862 83.4019C29.5734 83.3496 29.6606 83.2972 29.7303 83.2624C29.9396 83.1403 30.1488 83.0182 30.3406 82.8788C30.4278 82.8264 30.4976 82.7916 30.5673 82.7393C30.7766 82.5998 30.9684 82.4603 31.1776 82.3208C31.2474 82.2685 31.2997 82.2161 31.3694 82.1813C31.5787 82.0243 31.7705 81.8848 31.9623 81.7279C32.032 81.6756 32.0844 81.6233 32.1541 81.571C32.3459 81.414 32.5377 81.2571 32.7295 81.0827C32.7818 81.0304 32.8341 80.9781 32.8865 80.9432C33.0783 80.7689 33.2701 80.577 33.4619 80.4027C33.5142 80.3504 33.5491 80.3155 33.6014 80.2632C33.7932 80.0714 33.985 79.8796 34.1594 79.6878L34.1942 79.6529C36.4785 77.1768 39.6521 75.747 43 75.747C46.3479 75.747 49.5215 77.1594 51.7709 79.618C55.1188 83.2624 59.8094 85.6338 65.0754 85.9477C65.1277 85.9477 65.1801 85.9651 65.2324 85.9651C65.2672 85.9651 65.3195 85.9651 65.3544 85.9651C65.5114 85.9651 65.6857 85.9826 65.8427 85.9826C66.0345 85.9826 66.2263 85.9826 66.4181 85.9826C66.4704 85.9826 66.5053 85.9826 66.5576 85.9826C66.6099 85.9826 66.6448 85.9826 66.6971 85.9826C76.3921 85.7908 84.3609 78.6067 85.7733 69.2778C85.7733 69.2429 85.7733 69.208 85.7733 69.1732C85.8779 68.5803 85.9303 67.9874 85.9651 67.3771C85.9651 67.3771 85.9651 67.3597 85.9651 67.3423C85.9884 67.0051 86 66.668 86 66.3309V66.296C86 66.2263 86 66.174 86 66.1217ZM75.468 20.4538C74.91 23.9761 72.0852 26.8009 68.5803 27.3763C67.5864 27.5333 66.6099 27.5333 65.7032 27.3763C63.8548 27.045 61.9716 27.5333 60.6464 28.841L60.2105 29.277C58.5539 30.9335 58.2052 33.427 59.1817 35.5543C60.5418 38.4663 61.1346 41.8143 60.6813 45.3366C59.635 53.4797 52.9392 59.9489 44.7786 60.751C33.5491 61.8321 24.1504 52.4335 25.249 41.204C26.0685 32.9911 32.6075 26.2952 40.8029 25.3013C44.3601 24.8654 47.7255 25.4931 50.6723 26.923C52.7997 27.9343 55.3106 27.603 56.9846 25.929L57.3508 25.5629C58.676 24.2376 59.1642 22.3544 58.8329 20.5061C58.676 19.5819 58.6586 18.6229 58.8329 17.629C59.4084 14.1241 62.2332 11.2993 65.738 10.7238C71.4923 9.79968 76.4096 14.6995 75.468 20.4538Z"
      />
      <path fill={color} d="M43 56.1825C50.2805 56.1825 56.1825 50.2805 56.1825 43C56.1825 35.7195 50.2805 29.8175 43 29.8175C35.7195 29.8175 29.8175 35.7195 29.8175 43C29.8175 50.2805 35.7195 56.1825 43 56.1825Z" />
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
