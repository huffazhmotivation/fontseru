/* Ported from DesignSeru (src/engine/grid.ts, boundaryContours) — the same
   cell-merging logic: shared sides cancel out, the remaining sides are
   chained into loops (outer contours and holes). */
import type { Pt } from "../gridGeometry";

export interface Cell {
  key: string;
  poly: Pt[];
}

/* ---- gabungan sel → kontur ---- */

const vk = (p: Pt) => `${Math.round(p.x * 100)},${Math.round(p.y * 100)}`;

/** batas luar (dan lubang) dari himpunan sel: sisi bersama saling menghapus, sisanya dirangkai jadi loop */
export function boundaryContours(cells: Cell[]): Pt[][] {
  const edges = new Map<string, { a: Pt; b: Pt }>();
  for (const c of cells) {
    let poly = c.poly;
    // pastikan arah sama (area positif)
    let area = 0;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i],
        b = poly[(i + 1) % poly.length];
      area += a.x * b.y - b.x * a.y;
    }
    if (area < 0) poly = [...poly].reverse();
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i],
        b = poly[(i + 1) % poly.length];
      const rev = `${vk(b)}>${vk(a)}`;
      if (edges.has(rev)) edges.delete(rev);
      else edges.set(`${vk(a)}>${vk(b)}`, { a, b });
    }
  }
  const from = new Map<string, { a: Pt; b: Pt }[]>();
  for (const e of edges.values()) {
    const k = vk(e.a);
    from.set(k, [...(from.get(k) ?? []), e]);
  }
  const used = new Set<{ a: Pt; b: Pt }>();
  const loops: Pt[][] = [];
  for (const start of edges.values()) {
    if (used.has(start)) continue;
    const loop: Pt[] = [];
    let cur: { a: Pt; b: Pt } | undefined = start;
    while (cur && !used.has(cur)) {
      used.add(cur);
      loop.push(cur.a);
      cur = (from.get(vk(cur.b)) ?? []).find((e) => !used.has(e));
    }
    if (loop.length >= 3) loops.push(simplify(loop));
  }
  return loops.filter((l) => l.length >= 3);
}

/** buang titik yang sejajar */
function simplify(pts: Pt[]): Pt[] {
  let out = pts;
  for (let pass = 0; pass < 2; pass++) {
    out = out.filter((p, i) => {
      const a = out[(i - 1 + out.length) % out.length],
        b = out[(i + 1) % out.length];
      const cr = (p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x);
      return Math.abs(cr) > 1e-3;
    });
  }
  return out;
}
