import { memo } from "react";
import { Undo2, Eraser, Combine } from "lucide-react";
import { useAppStore } from "@/glyph/store";
import { GRID_SHAPES } from "../gridGeometry";
import { sbClear, sbCommit, sbUndo, sbView, useShapeBuilderVersion } from "./shapeBuilder";

/**
 * Canvas overlay of the Shape Builder: filled cells (grid mode) or the
 * regions between the selected objects (object mode), drawn in font space
 * (the group flips Y like the rest of the canvas).
 */
export const ShapeBuilderOverlay = memo(function ShapeBuilderOverlay({ ascender }: { ascender: number }) {
  useShapeBuilderVersion();
  const v = sbView();
  return (
    <g transform={`translate(0 ${ascender}) scale(1 -1)`} pointerEvents="none" data-testid="sb-overlay">
      {v.mode === "grid" && v.cellsD && <path d={v.cellsD} className="sb-cells" vectorEffect="non-scaling-stroke" />}
      {v.mode === "object" &&
        v.faceD.map((d, i) => (
          <path
            key={i}
            d={d}
            fillRule="evenodd"
            className={v.picked.has(i) ? "sb-face picked" : i === v.hover ? "sb-face hover" : "sb-face"}
            vectorEffect="non-scaling-stroke"
          />
        ))}
    </g>
  );
});

/** Floating bar over the canvas: what the builder is working on + Buat shape / Bersihkan / Urungkan. */
export function ShapeBuilderBar() {
  useShapeBuilderVersion();
  const gridShape = useAppStore((s) => s.gridShape);
  const selected = useAppStore((s) => s.selectedObjectIds.length);
  const v = sbView();
  const gridLabel = GRID_SHAPES.find((g) => g.id === gridShape)?.label ?? "Grid";
  const hint =
    v.mode === "grid"
      ? v.count
        ? `${v.count} sel terisi`
        : `Gores di grid ${gridLabel} untuk mengisi sel · Alt = hapus${selected === 1 ? " · pilih 2 objek atau lebih untuk mode objek" : ""}`
      : v.notice === "loading"
        ? "Menyiapkan wilayah…"
        : v.notice === "too-big"
          ? "Terlalu banyak kurva. Pilih lebih sedikit objek."
          : v.notice === "no-regions"
            ? "Objek terpilih tidak membentuk wilayah tertutup."
            : v.count
              ? `${v.count} wilayah dipilih`
              : "Gores melintasi wilayah untuk memilih · Alt = keluarkan";
  return (
    <div className="fm-sb-bar" data-testid="sb-bar" onPointerDown={(e) => e.stopPropagation()}>
      <span className="fm-sb-mode">{v.mode === "grid" ? "Grid" : "Objek"}</span>
      <span className="fm-sb-hint">{hint}</span>
      <button type="button" className="fm-sb-btn" onClick={() => sbUndo()} disabled={!v.canUndo} title="Urungkan goresan terakhir (⌘Z)" data-testid="sb-undo">
        <Undo2 size={13} />
      </button>
      <button type="button" className="fm-sb-btn" onClick={() => sbClear()} disabled={!v.count} title="Bersihkan" data-testid="sb-clear">
        <Eraser size={13} />
      </button>
      <button type="button" className="fm-sb-make" onClick={() => sbCommit()} disabled={!v.count} data-testid="sb-commit">
        <Combine size={13} /> Buat shape
      </button>
    </div>
  );
}
