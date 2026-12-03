/* Ported verbatim from DesignSeru (src/engine/faces.ts) — same Shape Builder engine.
   Runs in a Y-down space; the FontSeru side flips Y in and out (see shapeBuilder/objects.ts). */
/* Wilayah tertutup (face) dari persilangan banyak garis / bentuk — dasar Shape Builder mode objek.
   Alur: semua kurva dipotong di titik silang → graf planar (simpul + sisi bezier) → sisi buntu & jembatan dibuang →
   tiap wilayah ditelusuri lewat half-edge. Penggabungan wilayah = sisi bersama saling meniadakan, sisa sisi disambung jadi kontur
   (tanpa boolean, jadi kurva asli tetap kurva dan tidak ada sisa serpihan). */
import type paper from 'paper/dist/paper-core';
export interface Pt { x: number; y: number }

/** satu segmen bezier kubik: x0,y0, c1x,c1y, c2x,c2y, x1,y1 (koordinat dunia) */
export type Bez = [number, number, number, number, number, number, number, number];

export interface Edge {
  a: number;
  b: number;
  v: Bez;
  alive: boolean;
}

export interface Graph {
  nodes: Pt[];
  edges: Edge[];
  /** half-edge keluar tiap simpul, urut sudut. half-edge h = sisi (h>>1), arah (h&1 ? b→a : a→b) */
  out: number[][];
  pos: Map<number, number>;
}

export interface Face {
  id: number;
  /** half-edge kontur luar + kontur lubang (komponen lain yang berada di dalam wilayah ini) */
  outerH: number[];
  holeH: number[][];
  outerPoly: Pt[];
  holePolys: Pt[][];
  area: number;
  /** titik yang pasti berada di dalam wilayah (untuk mencari warna objek di bawahnya) */
  probe: Pt;
  bbox: [number, number, number, number];
}

const EPS = 0.02; // jarak (px dunia) dua titik dianggap simpul yang sama
const TEPS = 1e-4;
const MAX_CURVES = 4000;
/** tanda luas bertanda (shoelace, sumbu y ke bawah) untuk wilayah yang tertutup; kontur luar keseluruhan bertanda sebaliknya */
const BOUNDED = 1;

const straight = (v: ArrayLike<number>) => Math.abs(v[2] - v[0]) + Math.abs(v[3] - v[1]) + Math.abs(v[4] - v[6]) + Math.abs(v[5] - v[7]) < 1e-9;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function cut(v: ArrayLike<number>, u: number): [Bez, Bez] {
  const [x0, y0, x1, y1, x2, y2, x3, y3] = v as unknown as number[];
  const ax = lerp(x0, x1, u),
    ay = lerp(y0, y1, u),
    bx = lerp(x1, x2, u),
    by = lerp(y1, y2, u),
    cx = lerp(x2, x3, u),
    cy = lerp(y2, y3, u);
  const dx = lerp(ax, bx, u),
    dy = lerp(ay, by, u),
    ex = lerp(bx, cx, u),
    ey = lerp(by, cy, u);
  const fx = lerp(dx, ex, u),
    fy = lerp(dy, ey, u);
  return [
    [x0, y0, ax, ay, dx, dy, fx, fy],
    [fx, fy, ex, ey, cx, cy, x3, y3],
  ];
}

/** potong kurva di waktu-waktu t (urut naik). Garis lurus tetap lurus (tanpa handle liar). */
function splitCurve(v: ArrayLike<number>, ts: number[]): Bez[] {
  const out: Bez[] = [];
  if (straight(v)) {
    // handle berimpit dengan ujung → posisi pada garis = 3t² − 2t³ (bukan linear terhadap t)
    const all = [0, ...ts, 1].map((t) => 3 * t * t - 2 * t * t * t);
    for (let i = 0; i < all.length - 1; i++) {
      const x0 = lerp(v[0], v[6], all[i]),
        y0 = lerp(v[1], v[7], all[i]),
        x1 = lerp(v[0], v[6], all[i + 1]),
        y1 = lerp(v[1], v[7], all[i + 1]);
      out.push([x0, y0, x0, y0, x1, y1, x1, y1]);
    }
    return out;
  }
  let cur: Bez = Array.from(v) as Bez;
  let t0 = 0;
  for (const t of ts) {
    const [l, r] = cut(cur, (t - t0) / (1 - t0));
    out.push(l);
    cur = r;
    t0 = t;
  }
  out.push(cur);
  return out;
}

const reverseBez = (v: Bez): Bez => [v[6], v[7], v[4], v[5], v[2], v[3], v[0], v[1]];

/** titik-titik poligon pendekatan sebuah bezier (tanpa titik akhir) */
function sampleBez(v: Bez, out: Pt[]) {
  out.push({ x: v[0], y: v[1] });
  if (straight(v)) return;
  const n = 16;
  for (let i = 1; i < n; i++) {
    const t = i / n,
      u = 1 - t;
    const a = u * u * u,
      b = 3 * u * u * t,
      c = 3 * u * t * t,
      d = t * t * t;
    out.push({ x: a * v[0] + b * v[2] + c * v[4] + d * v[6], y: a * v[1] + b * v[3] + c * v[5] + d * v[7] });
  }
}

const shoelace = (p: Pt[]) => {
  let s = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += p[j].x * p[i].y - p[i].x * p[j].y;
  return s / 2;
};

export function inPoly(p: Pt, poly: Pt[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i],
      b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}

export const pointInFace = (f: Face, p: Pt) => {
  const b = f.bbox;
  if (p.x < b[0] || p.x > b[2] || p.y < b[1] || p.y > b[3]) return false;
  return inPoly(p, f.outerPoly) && !f.holePolys.some((h) => inPoly(p, h));
};

/** titik di dalam wilayah: tengah selang terpanjang pada beberapa garis pindai */
function probeOf(polys: Pt[][], bbox: [number, number, number, number]): Pt {
  let best: Pt | null = null;
  let bestW = -1;
  for (const f of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8]) {
    const y = bbox[1] + (bbox[3] - bbox[1]) * f;
    const xs: number[] = [];
    for (const poly of polys)
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const a = poly[i],
          b = poly[j];
        if (a.y > y !== b.y > y) xs.push(((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x);
      }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const w = xs[k + 1] - xs[k];
      if (w > bestW) {
        bestW = w;
        best = { x: (xs[k] + xs[k + 1]) / 2, y };
      }
    }
    if (bestW > 2) break;
  }
  return best ?? { x: (bbox[0] + bbox[2]) / 2, y: (bbox[1] + bbox[3]) / 2 };
}

export const halfBez = (g: Graph, h: number): Bez => (h & 1 ? reverseBez(g.edges[h >> 1].v) : g.edges[h >> 1].v);
const startOf = (g: Graph, h: number) => (h & 1 ? g.edges[h >> 1].b : g.edges[h >> 1].a);

function tangentAngle(v: Bez, fwd: boolean) {
  const [x0, y0, x1, y1, x2, y2, x3, y3] = v;
  const cand = fwd
    ? [
        [x1 - x0, y1 - y0],
        [x2 - x0, y2 - y0],
        [x3 - x0, y3 - y0],
      ]
    : [
        [x2 - x3, y2 - y3],
        [x1 - x3, y1 - y3],
        [x0 - x3, y0 - y3],
      ];
  for (const c of cand) if (Math.hypot(c[0], c[1]) > 1e-6) return Math.atan2(c[1], c[0]);
  return 0;
}

function finishGraph(g: Graph) {
  g.out = g.nodes.map(() => []);
  g.edges.forEach((e, i) => {
    if (!e.alive) return;
    g.out[e.a].push(i * 2);
    g.out[e.b].push(i * 2 + 1);
  });
  const ang = (h: number) => tangentAngle(g.edges[h >> 1].v, !(h & 1));
  g.pos = new Map();
  for (const list of g.out) {
    const key = new Map(list.map((h) => [h, ang(h)] as const));
    list.sort((p, q) => key.get(p)! - key.get(q)!);
    list.forEach((h, i) => g.pos.set(h, i));
  }
}

/** buang sisi buntu (ujung garis yang tidak menyentuh apa pun) berulang sampai habis */
function prune(g: Graph) {
  for (;;) {
    const deg = new Array<number>(g.nodes.length).fill(0);
    for (const e of g.edges) if (e.alive) (deg[e.a]++, deg[e.b]++);
    let changed = false;
    for (const e of g.edges) if (e.alive && e.a !== e.b && (deg[e.a] === 1 || deg[e.b] === 1)) ((e.alive = false), (changed = true));
    if (!changed) return;
  }
}

/** half-edge berikutnya pada wilayah yang sama: dari saudara kembar, putar satu langkah di simpul tujuan */
function nextHalf(g: Graph, h: number, allowed?: Set<number>): number {
  const tw = h ^ 1;
  const v = startOf(g, tw);
  const list = g.out[v];
  const n = list.length;
  let i = g.pos.get(tw)!;
  for (let k = 0; k < n; k++) {
    i = (i - 1 + n) % n;
    if (!allowed || allowed.has(list[i])) return list[i];
  }
  return tw;
}

interface Cycle {
  h: number[];
  poly: Pt[];
  area: number;
  comp: number;
}

function traceCycles(g: Graph): Cycle[] {
  // komponen terhubung (union-find di simpul)
  const par = g.nodes.map((_, i) => i);
  const find = (x: number): number => (par[x] === x ? x : (par[x] = find(par[x])));
  for (const e of g.edges) if (e.alive) par[find(e.a)] = find(e.b);
  const seen = new Set<number>();
  const cycles: Cycle[] = [];
  g.edges.forEach((e, i) => {
    if (!e.alive) return;
    for (const h0 of [i * 2, i * 2 + 1]) {
      if (seen.has(h0)) continue;
      const hs: number[] = [];
      let h = h0;
      do {
        seen.add(h);
        hs.push(h);
        h = nextHalf(g, h);
      } while (h !== h0 && !seen.has(h) && hs.length <= g.edges.length * 2 + 2);
      const poly: Pt[] = [];
      for (const x of hs) sampleBez(halfBez(g, x), poly);
      cycles.push({ h: hs, poly, area: shoelace(poly), comp: find(startOf(g, h0)) });
    }
  });
  return cycles;
}

/** semua wilayah tertutup dari kumpulan path (koordinat dunia). null bila terlalu banyak kurva. */
export function buildFaces(paths: paper.Path[]): { faces: Face[]; graph: Graph } | null {
  const usable = paths.filter((p) => p.segments.length > 1);
  const total = usable.reduce((n, p) => n + p.curves.length, 0);
  if (total > MAX_CURVES) return null;

  // 1) titik silang per kurva
  const pidx = new Map<paper.Path, number>();
  usable.forEach((p, i) => pidx.set(p, i));
  const ts = usable.map((p) => p.curves.map(() => [] as number[]));
  const add = (loc: paper.CurveLocation | null | undefined) => {
    if (!loc || !loc.curve || !loc.curve.path) return;
    const pi = pidx.get(loc.curve.path as paper.Path);
    if (pi === undefined) return;
    // waktu dihitung ulang dari titik silangnya (nilai `time` bawaan paper tidak selalu linear pada kurva ini)
    const t = loc.curve.getTimeOf(loc.point) ?? loc.time;
    if (t > TEPS && t < 1 - TEPS) ts[pi][loc.curve.index].push(t);
  };
  const bounds = usable.map((p) => p.bounds);
  for (let i = 0; i < usable.length; i++) {
    // diri sendiri (kurva yang menyilang dirinya)
    for (const loc of (usable[i] as unknown as { getIntersections: () => paper.CurveLocation[] }).getIntersections()) {
      add(loc);
      add(loc.intersection);
    }
    for (let j = i + 1; j < usable.length; j++) {
      if (!bounds[i].intersects(bounds[j])) continue;
      for (const loc of usable[i].getIntersections(usable[j])) {
        add(loc);
        add(loc.intersection);
      }
    }
  }

  // 2) graf: simpul digabung per jarak, sisi = potongan bezier
  const g: Graph = { nodes: [], edges: [], out: [], pos: new Map() };
  const cellMap = new Map<string, number[]>();
  const nodeAt = (x: number, y: number) => {
    const cx = Math.floor(x / 0.1),
      cy = Math.floor(y / 0.1);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (const id of cellMap.get(`${cx + dx}:${cy + dy}`) ?? []) if (Math.hypot(g.nodes[id].x - x, g.nodes[id].y - y) < EPS) return id;
    const id = g.nodes.length;
    g.nodes.push({ x, y });
    const k = `${cx}:${cy}`;
    const l = cellMap.get(k);
    if (l) l.push(id);
    else cellMap.set(k, [id]);
    return id;
  };
  const seenEdge = new Set<string>();
  usable.forEach((p, pi) =>
    p.curves.forEach((c, ci) => {
      const list = ts[pi][ci].sort((a, b) => a - b).filter((t, i, arr) => !i || t - arr[i - 1] > TEPS);
      for (const bz of splitCurve((c as unknown as { getValues(): number[] }).getValues(), list)) {
        const a = nodeAt(bz[0], bz[1]),
          b = nodeAt(bz[6], bz[7]);
        // rapatkan ujung ke simpul supaya wilayah tertutup rapat; handle ikut bergeser agar garis lurus tetap lurus
        const sx = g.nodes[a].x - bz[0],
          sy = g.nodes[a].y - bz[1],
          ex = g.nodes[b].x - bz[6],
          ey = g.nodes[b].y - bz[7];
        bz[0] += sx;
        bz[1] += sy;
        bz[2] += sx;
        bz[3] += sy;
        bz[4] += ex;
        bz[5] += ey;
        bz[6] += ex;
        bz[7] += ey;
        bz[0] = g.nodes[a].x;
        bz[1] = g.nodes[a].y;
        bz[6] = g.nodes[b].x;
        bz[7] = g.nodes[b].y;
        if (Math.abs(bz[2] - bz[0]) + Math.abs(bz[3] - bz[1]) < 1e-6) ((bz[2] = bz[0]), (bz[3] = bz[1]));
        if (Math.abs(bz[4] - bz[6]) + Math.abs(bz[5] - bz[7]) < 1e-6) ((bz[4] = bz[6]), (bz[5] = bz[7]));
        if (a === b) {
          const ext = Math.abs(bz[2] - bz[0]) + Math.abs(bz[3] - bz[1]) + Math.abs(bz[4] - bz[0]) + Math.abs(bz[5] - bz[1]);
          if (ext < 0.05) continue; // segmen nol
        }
        // sisi kembar (dua objek berbagi tepi yang sama) cukup satu
        const mx = (bz[0] + 3 * bz[2] + 3 * bz[4] + bz[6]) / 8,
          my = (bz[1] + 3 * bz[3] + 3 * bz[5] + bz[7]) / 8;
        const key = `${Math.min(a, b)}:${Math.max(a, b)}:${Math.round(mx * 10)}:${Math.round(my * 10)}`;
        if (seenEdge.has(key)) continue;
        seenEdge.add(key);
        g.edges.push({ a, b, v: bz, alive: true });
      }
    }),
  );

  // 3) buang sisi buntu & jembatan (sisi yang kedua sisinya wilayah yang sama), ulangi sampai bersih
  let cycles: Cycle[] = [];
  for (let round = 0; round < 24; round++) {
    prune(g);
    finishGraph(g);
    cycles = traceCycles(g);
    const where = new Map<number, number>();
    cycles.forEach((c, ci) => c.h.forEach((h) => where.set(h, ci)));
    let bridged = false;
    g.edges.forEach((e, i) => {
      if (e.alive && where.get(i * 2) === where.get(i * 2 + 1)) ((e.alive = false), (bridged = true));
    });
    if (!bridged) break;
  }

  // 4) wilayah (kontur bertanda tertutup) + lubang (kontur luar komponen lain di dalamnya)
  const faces: Face[] = [];
  const outers: Cycle[] = [];
  for (const c of cycles) {
    if (Math.abs(c.area) < 0.25) continue;
    if (Math.sign(c.area) === BOUNDED) {
      let x0 = Infinity,
        y0 = Infinity,
        x1 = -Infinity,
        y1 = -Infinity;
      for (const p of c.poly) (x0 = Math.min(x0, p.x), y0 = Math.min(y0, p.y), x1 = Math.max(x1, p.x), y1 = Math.max(y1, p.y));
      faces.push({ id: faces.length, outerH: c.h, holeH: [], outerPoly: c.poly, holePolys: [], area: Math.abs(c.area), probe: { x: 0, y: 0 }, bbox: [x0, y0, x1, y1] });
    } else outers.push(c);
  }
  const compOf = (f: Face) => cycles.find((c) => c.h === f.outerH)!.comp;
  const bySize = [...faces].sort((a, b) => a.area - b.area);
  for (const o of outers) {
    const pt = o.poly[0];
    const host = bySize.find((f) => f.area > Math.abs(o.area) && compOf(f) !== o.comp && pointInFace(f, pt));
    if (host) {
      host.holeH.push(o.h);
      host.holePolys.push(o.poly);
    }
  }
  for (const f of faces) f.probe = probeOf([f.outerPoly, ...f.holePolys], f.bbox);
  return { faces, graph: g };
}

/** gabungkan beberapa wilayah jadi kontur-kontur bezier (sisi bersama saling meniadakan) */
export function mergeFaces(g: Graph, faces: Face[]): Bez[][] {
  const rem = new Set<number>();
  for (const f of faces) for (const h of [f.outerH, ...f.holeH].flat()) rem.add(h);
  for (const h of [...rem]) if (rem.has(h ^ 1)) (rem.delete(h), rem.delete(h ^ 1));
  const seen = new Set<number>();
  const contours: Bez[][] = [];
  for (const h0 of rem) {
    if (seen.has(h0)) continue;
    const bz: Bez[] = [];
    let h = h0;
    let guard = 0;
    do {
      seen.add(h);
      bz.push(halfBez(g, h));
      h = nextHalf(g, h, rem);
    } while (h !== h0 && !seen.has(h) && ++guard < 100000);
    contours.push(simplifyStraight(bz));
  }
  return contours;
}

/** gabungkan garis lurus berurutan yang searah (simpul pertemuan bekas persilangan tidak perlu dipertahankan) */
function simplifyStraight(bz: Bez[]): Bez[] {
  if (bz.length < 3) return bz;
  const out: Bez[] = [];
  for (const b of bz) {
    const last = out[out.length - 1];
    if (last && straight(last) && straight(b) && collinear(last, b)) out[out.length - 1] = [last[0], last[1], last[0], last[1], b[6], b[7], b[6], b[7]];
    else out.push(b);
  }
  // sambungan di titik awal kontur
  const f = out[0],
    l = out[out.length - 1];
  if (out.length > 2 && straight(f) && straight(l) && collinear(l, f)) {
    out.pop();
    out[0] = [l[0], l[1], l[0], l[1], f[6], f[7], f[6], f[7]];
  }
  return out;
}
function collinear(a: Bez, b: Bez) {
  const ux = a[6] - a[0],
    uy = a[7] - a[1],
    vx = b[6] - b[0],
    vy = b[7] - b[1];
  const cross = ux * vy - uy * vx;
  const dot = ux * vx + uy * vy;
  return dot > 0 && Math.abs(cross) <= 1e-6 * Math.hypot(ux, uy) * Math.hypot(vx, vy);
}

/** kontur bezier → anchor path (handle yang berimpit dengan titiknya dibuang) */
export function bezToAnchors(bz: Bez[]) {
  const same = (a: number, b: number) => Math.abs(a - b) < 1e-6;
  return bz.map((cur, i) => {
    const prev = bz[(i - 1 + bz.length) % bz.length];
    const hasOut = !(same(cur[2], cur[0]) && same(cur[3], cur[1]));
    const hasIn = !(same(prev[4], prev[6]) && same(prev[5], prev[7]));
    return {
      x: cur[0],
      y: cur[1],
      ix: hasIn ? prev[4] : cur[0],
      iy: hasIn ? prev[5] : cur[1],
      ox: hasOut ? cur[2] : cur[0],
      oy: hasOut ? cur[3] : cur[1],
      kind: 'sharp' as const,
    };
  });
}

/** Path2D (koordinat dunia) satu wilayah, lubang ikut (isi even-odd) */
export function faceTo2D(g: Graph, f: Face): Path2D {
  const p = new Path2D();
  for (const cyc of [f.outerH, ...f.holeH]) {
    cyc.forEach((h, i) => {
      const v = halfBez(g, h);
      if (!i) p.moveTo(v[0], v[1]);
      if (straight(v)) p.lineTo(v[6], v[7]);
      else p.bezierCurveTo(v[2], v[3], v[4], v[5], v[6], v[7]);
    });
    p.closePath();
  }
  return p;
}
