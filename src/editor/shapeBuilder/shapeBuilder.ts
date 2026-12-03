/**
 * Shape Builder — same engine and behaviour as DesignSeru's
 * (src/tools/shapebuilder.ts there), adapted to FontSeru's glyph outlines.
 *
 *  • Grid mode: drag across the guideline grid to fill cells (starting on a
 *    filled cell, or holding Alt, erases). "Buat shape" turns the filled
 *    cells into ONE shape: shared sides cancel, the rest become its outer
 *    contours and holes (cells.ts). Cells are the very cells of the grid on
 *    screen (gridGeometry), so every grid template works, the new ones too.
 *  • Object mode (2+ objects selected): every closed region formed where
 *    their outlines cross is offered (faces.ts, a planar graph of the real
 *    Bézier edges — curves stay curves). Drag across regions to pick them,
 *    "Buat shape" merges the picked regions into one new shape placed above
 *    the selection; the original objects are left untouched, exactly like
 *    DesignSeru.
 *
 * State lives here (not in the app store): strokes are cheap, frequent and
 * have their own undo (each stroke) until a shape is made; making the shape
 * is one normal, undoable glyph edit.
 */
import { useSyncExternalStore } from "react";
import { useAppStore } from "@/glyph/store";
import { gridCellAt, type GridShape, type Pt } from "../gridGeometry";
import { boundaryContours, type Cell } from "./cells";
import { bezToAnchors, buildFaces, mergeFaces, pointInFace, halfBez, type Face, type Graph, type Bez } from "./faces";
import { fitClosedOutline } from "@/trace/precisionTrace";
import { brushOutlineContours } from "@/brushes/strokeToOutline";
import { shortId } from "@/utils/id";
import type { Contour, GlyphOutline, PathNode, VectorObject } from "@/types/geometry";
import type paper from "paper/dist/paper-core";

/* ------------------------------------------------------------------ store */

let version = 0;
const listeners = new Set<() => void>();
function emit() {
  version++;
  listeners.forEach((l) => l());
}
export function useShapeBuilderVersion(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version
  );
}

/* ------------------------------------------------------------------ grid mode */

const cells = new Map<string, Cell>();
const history: Map<string, Cell>[] = [];
let paint: "add" | "erase" | null = null;
let last: Pt | null = null;
let strokeChanged = false;
let gridSig = "";

function gridParams(): { shape: GridShape; size: number } {
  const s = useAppStore.getState();
  return { shape: s.gridShape, size: Math.max(2, s.gridSize) };
}
/** Changing the grid (shape or size) starts over: old cells no longer line up. */
function syncGrid() {
  const g = gridParams();
  const k = `${g.shape}:${g.size}`;
  if (k !== gridSig) {
    gridSig = k;
    cells.clear();
    history.length = 0;
  }
  return g;
}
function stamp(p: Pt) {
  const g = syncGrid();
  const c = gridCellAt(g.shape, g.size, p);
  if (!paint) return;
  if (paint === "add") {
    if (!cells.has(c.key)) {
      cells.set(c.key, { key: c.key, poly: c.polygon });
      strokeChanged = true;
    }
  } else if (cells.delete(c.key)) strokeChanged = true;
}

/* ------------------------------------------------------------------ object mode */

type Paper = typeof paper;
let paperLib: Paper | null = null;
let paperLoading: Promise<void> | null = null;
function loadPaper(): Promise<void> {
  if (paperLib) return Promise.resolve();
  if (!paperLoading) {
    paperLoading = import("paper/dist/paper-core").then((m) => {
      const lib = ((m as unknown as { default?: Paper }).default ?? (m as unknown as Paper)) as Paper;
      lib.setup(new lib.Size(1, 1));
      paperLib = lib;
      obj = null;
      emit();
    });
  }
  return paperLoading;
}

interface ObjData {
  key: string;
  tops: string[];
  faces: Face[];
  graph: Graph | null;
  tooBig: boolean;
  /** Face outlines as SVG path data in FONT space (Y-up), for the overlay. */
  faceD: string[];
}
let obj: ObjData | null = null;
let objPaint: "add" | "erase" | null = null;
let objPicked: number[] = [];
const objHistory: number[][] = [];
let objStrokeChanged = false;
let objHover = -1;
let objLast: Pt | null = null;

const isStroke = (o: VectorObject) => o.kind === "line" || (o.kind === "brush" && o.brushType === "monoline");

/** Objects of the active glyph the builder works on: the selection, in stacking order. */
function targets(): { outline: GlyphOutline; objects: VectorObject[] } | null {
  const s = useAppStore.getState();
  const g = s.glyphs[s.activeChar];
  if (!g) return null;
  const outline = s.liveOutline ?? g.outline;
  const sel = new Set(s.selectedObjectIds);
  return { outline, objects: outline.objects.filter((o) => sel.has(o.id) && o.contours.length > 0) };
}

/** Object mode = 2+ usable objects selected (same rule as DesignSeru's "auto"). */
export function sbObjectMode(): boolean {
  const t = targets();
  return !!t && t.objects.length >= 2;
}

function objReset() {
  objPicked = [];
  objHistory.length = 0;
  objPaint = null;
  objLast = null;
  objHover = -1;
}

/** Contour → paper path in the engine's Y-down space. */
function toPaperPath(P: Paper, c: Contour): paper.Path {
  const segs = c.nodes.map((n) => {
    const pt = new P.Point(n.point.x, -n.point.y);
    const hin = n.handleIn ? new P.Point(n.handleIn.x - n.point.x, -(n.handleIn.y - n.point.y)) : undefined;
    const hout = n.handleOut ? new P.Point(n.handleOut.x - n.point.x, -(n.handleOut.y - n.point.y)) : undefined;
    return new P.Segment(pt, hin, hout);
  });
  return new P.Path({ segments: segs, closed: c.closed, insert: false });
}

function objData(): ObjData | null {
  const t = targets();
  if (!t || t.objects.length < 2) return null;
  const s = useAppStore.getState();
  const key = `${s.activeChar}|${t.objects.map((o) => o.id).join(",")}`;
  if (obj && obj.key === key && obj.tops.every((id, i) => t.objects[i]?.id === id)) return obj;
  if (!paperLib) {
    void loadPaper();
    return null;
  }
  const P = paperLib;
  const prevKey = obj?.key;
  const paths: paper.Path[] = [];
  for (const o of t.objects) {
    // Brush strokes count with their real ink silhouette; Pen lines / monoline
    // strokes are open cutters (like a "line" in DesignSeru).
    const contours = o.kind === "brush" && o.brushType !== "monoline" ? brushOutlineContours(o) : o.contours;
    for (const c of contours) if (c.nodes.length > 1) paths.push(toPaperPath(P, isStroke(o) ? { ...c } : c));
  }
  const built = buildFaces(paths);
  const data: ObjData = { key, tops: t.objects.map((o) => o.id), faces: [], graph: null, tooBig: false, faceD: [] };
  if (!built) data.tooBig = true;
  else {
    data.faces = built.faces;
    data.graph = built.graph;
    data.faceD = built.faces.map((f) => faceToFontD(built.graph, f));
  }
  obj = data;
  if (prevKey !== key) objReset();
  return data;
}

/** One face as SVG path data in font space (Y flipped back to Y-up). */
function faceToFontD(g: Graph, f: Face): string {
  let d = "";
  for (const cyc of [f.outerH, ...f.holeH]) {
    cyc.forEach((h, i) => {
      const v = halfBez(g, h);
      if (!i) d += `M${v[0]} ${-v[1]}`;
      d += `C${v[2]} ${-v[3]} ${v[4]} ${-v[5]} ${v[6]} ${-v[7]}`;
    });
    d += "Z";
  }
  return d;
}

/** Engine points are Y-down; faces are looked up with the flipped point. */
const faceAt = (d: ObjData, p: Pt): number => {
  const q = { x: p.x, y: -p.y };
  for (const f of d.faces) if (pointInFace(f, q)) return f.id;
  return -1;
};

function stampObj(p: Pt) {
  const d = objData();
  if (!d || !objPaint) return;
  const f = faceAt(d, p);
  objHover = f;
  if (f < 0) return;
  const at = objPicked.indexOf(f);
  if (objPaint === "add") {
    if (at < 0) {
      objPicked.push(f);
      objStrokeChanged = true;
    }
  } else if (at >= 0) {
    objPicked.splice(at, 1);
    objStrokeChanged = true;
  }
}

/* ------------------------------------------------------------------ public API */

export type SbNotice = "need-objects" | "no-regions" | "too-big" | "loading" | null;
let notice: SbNotice = null;
export const sbNotice = () => notice;

/** Pointer down (font-space point). `hitScale` = font units per screen px. */
export function sbDown(p: Pt, alt: boolean, hitScale: number) {
  notice = null;
  if (sbObjectMode()) {
    const d = objData();
    if (!d) {
      notice = "loading";
      emit();
      return;
    }
    if (d.tooBig) { notice = "too-big"; emit(); return; }
    if (!d.faces.length) { notice = "no-regions"; emit(); return; }
    const f = faceAt(d, p);
    objPaint = alt || (f >= 0 && objPicked.includes(f)) ? "erase" : "add";
    objHistory.push([...objPicked]);
    if (objHistory.length > 200) objHistory.shift();
    objStrokeChanged = false;
    objLast = p;
    stampObj(p);
    emit();
    return;
  }
  void hitScale;
  const g = syncGrid();
  const c = gridCellAt(g.shape, g.size, p);
  paint = alt || cells.has(c.key) ? "erase" : "add";
  history.push(new Map(cells));
  if (history.length > 200) history.shift();
  strokeChanged = false;
  last = p;
  stamp(p);
  emit();
}

export function sbMove(p: Pt, hitScale: number) {
  if (objPaint) {
    const from = objLast ?? p;
    const n = Math.max(1, Math.ceil(Math.hypot(p.x - from.x, p.y - from.y) / (3 * hitScale)));
    for (let i = 1; i <= n; i++) stampObj({ x: from.x + ((p.x - from.x) * i) / n, y: from.y + ((p.y - from.y) * i) / n });
    objLast = p;
    emit();
    return;
  }
  if (!paint) return;
  const g = gridParams();
  // fill every cell along the drag so fast strokes don't skip any
  const from = last ?? p;
  const n = Math.max(1, Math.ceil((Math.hypot(p.x - from.x, p.y - from.y) / g.size) * 3));
  for (let i = 1; i <= n; i++) stamp({ x: from.x + ((p.x - from.x) * i) / n, y: from.y + ((p.y - from.y) * i) / n });
  last = p;
  emit();
}

export function sbUp() {
  if (objPaint) {
    if (!objStrokeChanged) objHistory.pop();
    objPaint = null;
    objLast = null;
    emit();
    return;
  }
  if (paint && !strokeChanged) history.pop();
  paint = null;
  last = null;
  emit();
}

/** Hover highlight of the region under the pointer (object mode). */
export function sbHover(p: Pt) {
  if (objPaint || !sbObjectMode()) {
    if (objHover !== -1) { objHover = -1; emit(); }
    return;
  }
  const d = objData();
  const f = d ? faceAt(d, p) : -1;
  if (f !== objHover) { objHover = f; emit(); }
}

export const sbActive = () => paint !== null || objPaint !== null;

/** Undo the last stroke (before a shape is made). False when there is nothing to undo. */
export function sbUndo(): boolean {
  if (sbObjectMode()) {
    const prev = objHistory.pop();
    if (!prev) return false;
    objPicked = prev;
    emit();
    return true;
  }
  const prev = history.pop();
  if (!prev) return false;
  cells.clear();
  for (const [k, c] of prev) cells.set(k, c);
  emit();
  return true;
}

export function sbClear() {
  if (sbObjectMode()) {
    if (objPicked.length) objHistory.push([...objPicked]);
    objPicked = [];
  } else {
    if (cells.size) history.push(new Map(cells));
    cells.clear();
  }
  paint = null;
  objPaint = null;
  emit();
}

/** Drop everything (tool switched away, glyph changed). */
export function sbReset() {
  cells.clear();
  history.length = 0;
  paint = null;
  objReset();
  obj = null;
  notice = null;
  emit();
}

export function sbCount(): number {
  return sbObjectMode() ? objPicked.length : cells.size;
}

// Arc cells are polygons (16 points per quarter circle); fitting with a
// tolerance just above that polygon's own error turns them back into a few
// real curves (a full circle → 4 nodes) while corners stay sharp.
const nodesFromPoly = (poly: Pt[], smooth: boolean, size = 100): PathNode[] =>
  smooth
    ? fitClosedOutline(densify(poly, Math.max(0.75, size / 150)), { tolerance: Math.max(0.5, size * 0.008), cornerAngle: 40 })
    : poly.map((p) => ({ id: shortId("node"), point: { x: p.x, y: p.y }, handleIn: null, handleOut: null, type: "corner" }));

/** Evenly resample a closed polygon (for curve fitting of arc-cell grids). */
function densify(poly: Pt[], step: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
    for (let k = 0; k < n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  return out;
}

function insertShape(contours: Contour[], aboveId: string | null) {
  const s = useAppStore.getState();
  const g = s.glyphs[s.activeChar];
  if (!g || !contours.length) return null;
  const base = useAppStore.getState().glyphs[s.activeChar].outline;
  const shape: VectorObject = { id: shortId("obj"), kind: "shape", contours };
  const objects = base.objects.slice();
  const at = aboveId ? objects.findIndex((o) => o.id === aboveId) : -1;
  if (at >= 0) objects.splice(at + 1, 0, shape);
  else objects.push(shape);
  useAppStore.getState().commitOutline(s.activeChar, { objects });
  return shape.id;
}

/** Turn the filled cells / picked regions into one shape. Returns false when there was nothing to build. */
export function sbCommit(): boolean {
  if (sbObjectMode()) {
    const d = objData();
    if (!d || !d.graph || !objPicked.length) return false;
    const merged = mergeFaces(d.graph, objPicked.map((i) => d.faces[i]));
    const contours: Contour[] = merged.map((bz: Bez[]) => ({
      id: shortId("contour"),
      closed: true,
      nodes: bezToAnchors(bz).map((a) => {
        const hasIn = a.ix !== a.x || a.iy !== a.y;
        const hasOut = a.ox !== a.x || a.oy !== a.y;
        return {
          id: shortId("node"),
          point: { x: a.x, y: -a.y },
          handleIn: hasIn ? { x: a.ix, y: -a.iy } : null,
          handleOut: hasOut ? { x: a.ox, y: -a.oy } : null,
          type: "corner" as const,
        };
      }),
    }));
    insertShape(contours, d.tops[d.tops.length - 1]);
    // the originals are kept; the picking starts fresh on the new outline
    objReset();
    obj = null;
    emit();
    return true;
  }
  const loops = boundaryContours([...cells.values()]);
  if (!loops.length) return false;
  const gp = gridParams();
  const smooth = gp.shape === "circle" || gp.shape === "roundel";
  const contours: Contour[] = loops.map((pts) => ({ id: shortId("contour"), closed: true, nodes: nodesFromPoly(pts, smooth, gp.size) }));
  insertShape(contours, null);
  // stay in Shape Builder with an empty grid, ready for the next shape
  cells.clear();
  history.length = 0;
  emit();
  return true;
}

/* ------------------------------------------------------------------ render data */

export interface SbView {
  mode: "grid" | "object";
  /** Filled cells as one SVG path (font space). */
  cellsD: string;
  count: number;
  faceD: string[];
  picked: Set<number>;
  hover: number;
  canUndo: boolean;
  notice: SbNotice;
  /** Bounding box of what's filled/picked (font space), for placing the action bar. */
  bounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
}

let cellsDCache: { v: number; d: string } = { v: -1, d: "" };
export function sbView(): SbView {
  if (sbObjectMode()) {
    const d = objData();
    let bounds: SbView["bounds"] = null;
    if (d) {
      for (const id of objPicked) {
        const b = d.faces[id]?.bbox;
        if (!b) continue;
        // bbox is Y-down → flip
        const bb = { minX: b[0], maxX: b[2], minY: -b[3], maxY: -b[1] };
        bounds = bounds
          ? { minX: Math.min(bounds.minX, bb.minX), minY: Math.min(bounds.minY, bb.minY), maxX: Math.max(bounds.maxX, bb.maxX), maxY: Math.max(bounds.maxY, bb.maxY) }
          : bb;
      }
    }
    return {
      mode: "object",
      cellsD: "",
      count: objPicked.length,
      faceD: d?.faceD ?? [],
      picked: new Set(objPicked),
      hover: objHover,
      canUndo: objHistory.length > 0,
      notice: d ? (d.tooBig ? "too-big" : !d.faces.length ? "no-regions" : notice) : "loading",
      bounds,
    };
  }
  if (cellsDCache.v !== version) {
    let d = "";
    for (const c of cells.values()) {
      c.poly.forEach((p, i) => (d += `${i ? "L" : "M"}${p.x} ${p.y}`));
      d += "Z";
    }
    cellsDCache = { v: version, d };
  }
  let bounds: SbView["bounds"] = null;
  for (const c of cells.values())
    for (const p of c.poly) {
      if (!bounds) bounds = { minX: p.x, minY: p.y, maxX: p.x, maxY: p.y };
      else {
        bounds.minX = Math.min(bounds.minX, p.x);
        bounds.minY = Math.min(bounds.minY, p.y);
        bounds.maxX = Math.max(bounds.maxX, p.x);
        bounds.maxY = Math.max(bounds.maxY, p.y);
      }
    }
  return {
    mode: "grid",
    cellsD: cellsDCache.d,
    count: cells.size,
    faceD: [],
    picked: new Set(),
    hover: -1,
    canUndo: history.length > 0,
    notice: null,
    bounds,
  };
}
