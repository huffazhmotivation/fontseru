/**
 * Guideline-grid geometry — one source of truth for every grid shape.
 *
 * Everything here lives in FONT space (Y-up). The canvas draws the grid as
 * an SVG <pattern> whose tile is described by `gridPatternSpec`, and the
 * Pixel brush snaps/fills cells using `gridCellAt` / `gridCellCenter` /
 * `gridCellPolygon`. Both read the same lattice definitions below, so a
 * painted cell always sits exactly on the visible guide lines.
 *
 * `size` is the grid "pitch" in font units:
 *   - square    cell edge
 *   - triangle  edge of an equilateral triangle
 *   - hexagon   flat-to-flat width of a (pointy-top) hexagon
 *   - circle    diameter of touching circles laid out on a square lattice
 *   - octagon   flat-to-flat width of the octagon in the 4.8.8 mosaic
 *               (octagons + the small diamonds between them)
 *   - cross     "Isometrik": square edge; each square also has both
 *               diagonals drawn, splitting it into 4 triangles
 *   - diamond   "Belah Ketupat": lattice of 45° lines; each cell is a
 *               rhombus (square turned 45°) whose diagonals are `size` long
 */
export type GridShape =
  | "square" | "triangle" | "hexagon" | "octagon" | "circle" | "cross" | "diamond"
  | "gap" | "brick" | "cube" | "slash" | "roundel";

export const GRID_SHAPES: ReadonlyArray<{ id: GridShape; label: string }> = [
  { id: "square", label: "Kotak" },
  { id: "triangle", label: "Segitiga" },
  { id: "hexagon", label: "Hexagon" },
  { id: "octagon", label: "Poligon" },
  { id: "circle", label: "Lingkaran" },
  { id: "cross", label: "Isometrik" },
  { id: "diamond", label: "Belah Ketupat" },
  { id: "gap", label: "Kotak Berjarak" },
  { id: "brick", label: "Bata" },
  { id: "cube", label: "Kubus 3D" },
  { id: "slash", label: "Segitiga Siku" },
  { id: "roundel", label: "Lingkaran Pecah" },
];

export const GRID_SIZE_MIN = 2;
export const GRID_SIZE_MAX = 400;

export function normalizeGridShape(v: unknown): GridShape {
  return GRID_SHAPES.some((g) => g.id === v) ? (v as GridShape) : "square";
}

const SQRT3 = Math.sqrt(3);
const SQRT2 = Math.SQRT2;

export interface Pt {
  x: number;
  y: number;
}

export interface GridCell {
  /** Stable identity of the cell within its shape/size lattice. */
  key: string;
  center: Pt;
  polygon: Pt[];
}

/* ------------------------------------------------------------------ *
 * Pattern tile (for rendering)
 * ------------------------------------------------------------------ */

export interface GridPatternSpec {
  width: number;
  height: number;
  /** SVG path data, in tile space. Edges that sit on the tile border are
   *  drawn on BOTH borders so the clipped half-strokes join into one line. */
  d: string;
}

const n = (v: number) => +v.toFixed(4);

export function gridPatternSpec(shape: GridShape, size: number): GridPatternSpec {
  const g = size;
  switch (shape) {
    case "triangle": {
      const r = (g * SQRT3) / 2;
      const h = 2 * r;
      return {
        width: g,
        height: h,
        d: `M0 0H${n(g)}M0 ${n(r)}H${n(g)}M0 ${n(h)}H${n(g)}M0 0L${n(g)} ${n(h)}M${n(g)} 0L0 ${n(h)}`,
      };
    }
    case "hexagon": {
      const a = g / SQRT3; // hex edge length
      const h = 3 * a;
      return {
        width: g,
        height: h,
        d:
          `M${n(g / 2)} 0L${n(g)} ${n(a / 2)}L${n(g)} ${n(1.5 * a)}L${n(g / 2)} ${n(2 * a)}` +
          `L0 ${n(1.5 * a)}L0 ${n(a / 2)}Z` +
          `M${n(g / 2)} ${n(2 * a)}V${n(h)}`,
      };
    }
    case "cross":
      // square outline + both diagonals; the corner-to-corner diagonals
      // continue across tile borders, so they join into unbroken lines
      return {
        width: g,
        height: g,
        d: `M0 0H${n(g)}M0 ${n(g)}H${n(g)}M0 0V${n(g)}M${n(g)} 0V${n(g)}M0 0L${n(g)} ${n(g)}M${n(g)} 0L0 ${n(g)}`,
      };
    case "diamond":
      // the two tile diagonals continue through neighbouring tiles as
      // unbroken 45° lines → a lattice of rhombi
      return { width: g, height: g, d: `M0 0L${n(g)} ${n(g)}M${n(g)} 0L0 ${n(g)}` };
    case "circle": {
      const r = g / 2;
      return {
        width: g,
        height: g,
        d: `M0 ${n(r)}A${n(r)} ${n(r)} 0 1 0 ${n(g)} ${n(r)}A${n(r)} ${n(r)} 0 1 0 0 ${n(r)}Z`,
      };
    }
    case "octagon": {
      const c = octagonCorner(g);
      return {
        width: g,
        height: g,
        d:
          `M${n(c)} 0H${n(g - c)}L${n(g)} ${n(c)}V${n(g - c)}L${n(g - c)} ${n(g)}H${n(c)}` +
          `L0 ${n(g - c)}V${n(c)}Z`,
      };
    }
    case "gap": {
      // double lines: big squares, gap lanes and the small squares where
      // lanes cross (all paintable), like DesignSeru's "Kotak berjarak"
      const m = gapMargin(g);
      return {
        width: g,
        height: g,
        d: `M0 ${n(m)}H${n(g)}M0 ${n(g - m)}H${n(g)}M${n(m)} 0V${n(g)}M${n(g - m)} 0V${n(g)}`,
      };
    }
    case "brick":
      // running bond: bricks 2g × g, every other row shifted by g
      return {
        width: 2 * g,
        height: 2 * g,
        d: `M0 0H${n(2 * g)}M0 ${n(g)}H${n(2 * g)}M0 ${n(2 * g)}H${n(2 * g)}M0 0V${n(g)}M${n(2 * g)} 0V${n(g)}M${n(g)} ${n(g)}V${n(2 * g)}`,
      };
    case "cube": {
      // hexagon grid (same as "hexagon") with every hexagon split into three
      // rhombi by a "Y" from its centre → tumbling blocks
      const a = g / SQRT3;
      const h = 3 * a;
      const hex = gridPatternSpec("hexagon", g).d;
      const ys = (cx: number, cy: number) =>
        [30, 150, 270]
          .map((deg) => {
            const t = (deg * Math.PI) / 180;
            return `M${n(cx)} ${n(cy)}L${n(cx + a * Math.cos(t))} ${n(cy + a * Math.sin(t))}`;
          })
          .join("");
      return {
        width: g,
        height: h,
        d: hex + ys(g / 2, a) + ys(0, 2.5 * a) + ys(g, 2.5 * a) + ys(0, -0.5 * a) + ys(g, -0.5 * a) + ys(g / 2, 4 * a),
      };
    }
    case "slash":
      // squares split by one diagonal → right triangles (45° block letters)
      return {
        width: g,
        height: g,
        d: `M0 0H${n(g)}M0 ${n(g)}H${n(g)}M0 0V${n(g)}M${n(g)} 0V${n(g)}M0 0L${n(g)} ${n(g)}`,
      };
    case "roundel": {
      // each square: its inscribed circle split into 4 quarter wedges, plus the
      // 4 curved corner pieces around it (rounded geometric lettering)
      const r = g / 2;
      return {
        width: g,
        height: g,
        d:
          `M0 0H${n(g)}M0 ${n(g)}H${n(g)}M0 0V${n(g)}M${n(g)} 0V${n(g)}M0 ${n(r)}H${n(g)}M${n(r)} 0V${n(g)}` +
          `M0 ${n(r)}A${n(r)} ${n(r)} 0 1 0 ${n(g)} ${n(r)}A${n(r)} ${n(r)} 0 1 0 0 ${n(r)}Z`,
      };
    }
    default:
      return {
        width: g,
        height: g,
        d: `M0 0H${n(g)}M0 ${n(g)}H${n(g)}M0 0V${n(g)}M${n(g)} 0V${n(g)}`,
      };
  }
}

/** "Kotak Berjarak": lane half-width = 10% of the pitch (squares are 80%). */
export const GAP_FILL = 0.8;
function gapMargin(g: number): number {
  return ((1 - GAP_FILL) / 2) * g;
}

/** Length cut off each octagon corner: a = p·(2−√2)/2 for flat-to-flat width p. */
function octagonCorner(p: number): number {
  return (p * (2 - SQRT2)) / 2;
}

/* ------------------------------------------------------------------ *
 * Cell lookup (for the Pixel brush)
 * ------------------------------------------------------------------ */

export function gridCellAt(shape: GridShape, size: number, p: Pt): GridCell {
  switch (shape) {
    case "triangle":
      return triangleCell(size, p);
    case "hexagon":
      return hexagonCell(size, p);
    case "octagon":
      return octagonCell(size, p);
    case "circle":
      return circleCell(size, p);
    case "cross":
      return crossCell(size, p);
    case "diamond":
      return diamondCell(size, p);
    case "gap":
      return gapCell(size, p);
    case "brick":
      return brickCell(size, p);
    case "cube":
      return cubeCell(size, p);
    case "slash":
      return slashCell(size, p);
    case "roundel":
      return roundelCell(size, p);
    default:
      return squareCell(size, Math.floor(p.x / size), Math.floor(p.y / size));
  }
}

export function gridCellCenter(shape: GridShape, size: number, p: Pt): Pt {
  if (shape === "square") {
    return { x: (Math.floor(p.x / size) + 0.5) * size, y: (Math.floor(p.y / size) + 0.5) * size };
  }
  return gridCellAt(shape, size, p).center;
}

function circleCell(g: number, p: Pt): GridCell {
  const cx = Math.floor(p.x / g);
  const cy = Math.floor(p.y / g);
  const center = { x: (cx + 0.5) * g, y: (cy + 0.5) * g };
  const polygon: Pt[] = [];
  const N = 28;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    polygon.push({ x: center.x + (g / 2) * Math.cos(a), y: center.y + (g / 2) * Math.sin(a) });
  }
  return { key: `c${cx},${cy}`, center, polygon };
}

// Square split by both diagonals into 4 triangles (0 bottom, 1 right, 2 top,
// 3 left in font space, Y-up). The cell centre is the triangle's centroid.
function crossCell(g: number, p: Pt): GridCell {
  const cx = Math.floor(p.x / g);
  const cy = Math.floor(p.y / g);
  const x0 = cx * g;
  const y0 = cy * g;
  const m = { x: x0 + g / 2, y: y0 + g / 2 };
  const dx = p.x - m.x;
  const dy = p.y - m.y;
  const c0 = { x: x0, y: y0 };
  const c1 = { x: x0 + g, y: y0 };
  const c2 = { x: x0 + g, y: y0 + g };
  const c3 = { x: x0, y: y0 + g };
  let side: number;
  let tri: Pt[];
  if (Math.abs(dx) >= Math.abs(dy)) {
    side = dx >= 0 ? 1 : 3;
    tri = side === 1 ? [c1, c2, m] : [c3, c0, m];
  } else {
    side = dy >= 0 ? 2 : 0;
    tri = side === 2 ? [c2, c3, m] : [c0, c1, m];
  }
  return {
    key: `x${cx},${cy},${side}`,
    center: { x: (tri[0].x + tri[1].x + tri[2].x) / 3, y: (tri[0].y + tri[1].y + tri[2].y) / 3 },
    polygon: tri,
  };
}

// Rhombus lattice: lines x+y = k·g and x−y = m·g. A point maps to (u, v) =
// (x+y, x−y); each unit square in (u, v) is one rhombus in font space.
function diamondCell(g: number, p: Pt): GridCell {
  const iu = Math.floor((p.x + p.y) / g);
  const iv = Math.floor((p.x - p.y) / g);
  const at = (a: number, b: number): Pt => ({ x: ((a + b) * g) / 2, y: ((a - b) * g) / 2 });
  const polygon = [at(iu, iv), at(iu + 1, iv), at(iu + 1, iv + 1), at(iu, iv + 1)];
  return { key: `r${iu},${iv}`, center: at(iu + 0.5, iv + 0.5), polygon };
}

function squareCell(g: number, cx: number, cy: number): GridCell {
  const x0 = cx * g;
  const y0 = cy * g;
  return {
    key: `s${cx},${cy}`,
    center: { x: x0 + g / 2, y: y0 + g / 2 },
    polygon: [
      { x: x0, y: y0 },
      { x: x0 + g, y: y0 },
      { x: x0 + g, y: y0 + g },
      { x: x0, y: y0 + g },
    ],
  };
}

// Triangle lattice: basis a=(g,0), b=(g/2, r), r = g·√3/2. A point maps to
// skew coords (u, v); each unit parallelogram splits into an "up" triangle
// (fu+fv<1) and a "down" triangle.
function triangleCell(g: number, p: Pt): GridCell {
  const r = (g * SQRT3) / 2;
  const v = p.y / r;
  const u = p.x / g - v / 2;
  const iu = Math.floor(u);
  const iv = Math.floor(v);
  const up = u - iu + (v - iv) < 1;
  const L = (m: number, k: number): Pt => ({ x: m * g + (k * g) / 2, y: k * r });
  const polygon = up
    ? [L(iu, iv), L(iu + 1, iv), L(iu, iv + 1)]
    : [L(iu + 1, iv), L(iu + 1, iv + 1), L(iu, iv + 1)];
  return {
    key: `t${iu},${iv},${up ? 0 : 1}`,
    center: {
      x: (polygon[0].x + polygon[1].x + polygon[2].x) / 3,
      y: (polygon[0].y + polygon[1].y + polygon[2].y) / 3,
    },
    polygon,
  };
}

// Pointy-top hex lattice, hex (0,0) centred at (g/2, a) with a = g/√3.
function hexagonCell(g: number, p: Pt): GridCell {
  const a = g / SQRT3;
  const x0 = g / 2;
  const y0 = a;
  const px = p.x - x0;
  const py = p.y - y0;
  const qf = ((SQRT3 / 3) * px - py / 3) / a;
  const rf = ((2 / 3) * py) / a;
  // cube rounding
  let q = Math.round(qf);
  let r = Math.round(rf);
  const s = Math.round(-qf - rf);
  const dq = Math.abs(q - qf);
  const dr = Math.abs(r - rf);
  const ds = Math.abs(s - (-qf - rf));
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  const cx = x0 + g * (q + r / 2);
  const cy = y0 + 1.5 * a * r;
  const polygon: Pt[] = [];
  for (let i = 0; i < 6; i++) {
    const ang = (Math.PI / 180) * (60 * i - 30);
    polygon.push({ x: cx + a * Math.cos(ang), y: cy + a * Math.sin(ang) });
  }
  return { key: `h${q},${r}`, center: { x: cx, y: cy }, polygon };
}

// 4.8.8 mosaic: octagons centred at ((i+½)p, (j+½)p), diamonds at (i·p, j·p).
function octagonCell(p: number, pt: Pt): GridCell {
  const c = octagonCorner(p);
  const ix = Math.floor(pt.x / p);
  const iy = Math.floor(pt.y / p);
  const cx = (ix + 0.5) * p;
  const cy = (iy + 0.5) * p;
  const dx = pt.x - cx;
  const dy = pt.y - cy;
  if (Math.abs(dx) + Math.abs(dy) <= p - c) {
    const h = p / 2;
    return {
      key: `o${ix},${iy}`,
      center: { x: cx, y: cy },
      polygon: [
        { x: cx - h + c, y: cy - h },
        { x: cx + h - c, y: cy - h },
        { x: cx + h, y: cy - h + c },
        { x: cx + h, y: cy + h - c },
        { x: cx + h - c, y: cy + h },
        { x: cx - h + c, y: cy + h },
        { x: cx - h, y: cy + h - c },
        { x: cx - h, y: cy - h + c },
      ],
    };
  }
  const kx = Math.round(pt.x / p);
  const ky = Math.round(pt.y / p);
  const mx = kx * p;
  const my = ky * p;
  return {
    key: `d${kx},${ky}`,
    center: { x: mx, y: my },
    polygon: [
      { x: mx, y: my - c },
      { x: mx + c, y: my },
      { x: mx, y: my + c },
      { x: mx - c, y: my },
    ],
  };
}

/**
 * Every grid cell touched by the polyline `pts` (consecutive samples are
 * interpolated finely enough that no cell is skipped), in first-visit order.
 */
export function gridCellsAlong(shape: GridShape, size: number, pts: ReadonlyArray<Pt>): GridCell[] {
  const seen = new Set<string>();
  const out: GridCell[] = [];
  const add = (p: Pt) => {
    const cell = gridCellAt(shape, size, p);
    if (seen.has(cell.key)) return;
    seen.add(cell.key);
    out.push(cell);
  };
  if (!pts.length) return out;
  add(pts[0]);
  const step = Math.max(size * 0.15, 0.5);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(1, Math.ceil(len / step));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      add({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return out;
}

/* ---- new lattices (DesignSeru-style templates) ---- */

const centroid = (poly: Pt[]): Pt => {
  let x = 0, y = 0;
  for (const q of poly) { x += q.x; y += q.y; }
  return { x: x / poly.length, y: y / poly.length };
};
const rectPoly = (x0: number, y0: number, x1: number, y1: number): Pt[] => [
  { x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 },
];

// Gap lattice: index 2k = the big square of pitch k, 2k+1 = the lane after it.
function gapIndex(v: number, g: number): number {
  const m = gapMargin(g);
  const u = v - m;
  const k = Math.floor(u / g);
  return 2 * k + (u - k * g < g - 2 * m ? 0 : 1);
}
function gapSpan(i: number, g: number): [number, number] {
  const m = gapMargin(g);
  const k = Math.floor(i / 2);
  return i % 2 === 0 ? [k * g + m, (k + 1) * g - m] : [(k + 1) * g - m, (k + 1) * g + m];
}
function gapCell(g: number, p: Pt): GridCell {
  const ix = gapIndex(p.x, g);
  const iy = gapIndex(p.y, g);
  const [x0, x1] = gapSpan(ix, g);
  const [y0, y1] = gapSpan(iy, g);
  const polygon = rectPoly(x0, y0, x1, y1);
  return { key: `g${ix},${iy}`, center: centroid(polygon), polygon };
}

function brickCell(g: number, p: Pt): GridCell {
  const j = Math.floor(p.y / g);
  const off = ((j % 2) + 2) % 2 ? g : 0;
  const i = Math.floor((p.x - off) / (2 * g));
  const x0 = i * 2 * g + off;
  const polygon = rectPoly(x0, j * g, x0 + 2 * g, (j + 1) * g);
  return { key: `b${i},${j}`, center: centroid(polygon), polygon };
}

function cubeCell(g: number, p: Pt): GridCell {
  const hex = hexagonCell(g, p);
  const c = hex.center;
  const a = g / SQRT3;
  const v = (deg: number): Pt => {
    const t = (deg * Math.PI) / 180;
    return { x: c.x + a * Math.cos(t), y: c.y + a * Math.sin(t) };
  };
  // spokes at 30°, 150°, 270° → rhombi around the vertices at 90°, 210°, 330°
  let ang = (Math.atan2(p.y - c.y, p.x - c.x) * 180) / Math.PI;
  if (ang < 30) ang += 360;
  const k = ang < 150 ? 0 : ang < 270 ? 1 : 2;
  const start = 30 + k * 120;
  const polygon = [c, v(start), v(start + 60), v(start + 120)];
  return { key: `${hex.key}:${k}`, center: centroid(polygon), polygon };
}

function slashCell(g: number, p: Pt): GridCell {
  const cx = Math.floor(p.x / g);
  const cy = Math.floor(p.y / g);
  const x0 = cx * g, y0 = cy * g;
  const c0 = { x: x0, y: y0 }, c1 = { x: x0 + g, y: y0 }, c2 = { x: x0 + g, y: y0 + g }, c3 = { x: x0, y: y0 + g };
  const lower = p.x - x0 >= p.y - y0;
  const polygon = lower ? [c0, c1, c2] : [c0, c2, c3];
  return { key: `l${cx},${cy},${lower ? 0 : 1}`, center: centroid(polygon), polygon };
}

/** Points along a quarter arc (centre c, radius r) from angle a0 to a1 (radians), ends included. */
const ARC_STEPS = 16;
function arcPts(c: Pt, r: number, a0: number, a1: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= ARC_STEPS; i++) {
    const t = a0 + ((a1 - a0) * i) / ARC_STEPS;
    // round so the wedge and the corner piece share bit-identical arc points
    out.push({ x: +(c.x + r * Math.cos(t)).toFixed(6), y: +(c.y + r * Math.sin(t)).toFixed(6) });
  }
  return out;
}
function roundelCell(g: number, p: Pt): GridCell {
  const ix = Math.floor(p.x / g);
  const iy = Math.floor(p.y / g);
  const r = g / 2;
  const c = { x: ix * g + r, y: iy * g + r };
  const qx = p.x >= c.x ? 1 : 0;
  const qy = p.y >= c.y ? 1 : 0;
  // quadrant angles (Y-up): q(1,1) 0..90°, q(0,1) 90..180°, q(0,0) 180..270°, q(1,0) 270..360°
  const base = qx && qy ? 0 : !qx && qy ? 90 : !qx && !qy ? 180 : 270;
  const a0 = (base * Math.PI) / 180;
  const a1 = ((base + 90) * Math.PI) / 180;
  const arc = arcPts(c, r, a0, a1);
  const inside = Math.hypot(p.x - c.x, p.y - c.y) <= r;
  const corner = { x: c.x + (qx ? r : -r), y: c.y + (qy ? r : -r) };
  const polygon = inside ? [c, ...arc] : [corner, ...arc.slice().reverse()];
  return { key: `o${ix},${iy},${qx}${qy},${inside ? 0 : 1}`, center: centroid(polygon), polygon };
}
