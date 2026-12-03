import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Minus, Plus } from "lucide-react";
import { useAppStore } from "@/glyph/store";
import { GRID_SHAPES, GRID_SIZE_MAX, GRID_SIZE_MIN, gridPatternSpec, type GridShape } from "@/editor/gridGeometry";

/**
 * Small picture of a grid template, drawn from the very same pattern tile the
 * canvas uses (gridPatternSpec), so the icon always matches the real grid.
 */
export function GridShapeIcon({ shape, size = 20 }: { shape: GridShape; size?: number }) {
  // pitch chosen so ~2–3 cells show inside the icon
  const pitch = shape === "brick" ? 7 : shape === "hexagon" || shape === "cube" || shape === "gap" ? 9 : 10;
  const spec = gridPatternSpec(shape, pitch);
  const id = `fm-grid-icon-${shape}`;
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true" className="fm-grid-icon">
      <defs>
        <pattern id={id} width={spec.width} height={spec.height} patternUnits="userSpaceOnUse" x={1} y={1}>
          <path d={spec.d} fill="none" stroke="currentColor" strokeWidth={1.1} />
        </pattern>
        <clipPath id={`${id}-clip`}>
          <rect x={1} y={1} width={18} height={18} rx={4} />
        </clipPath>
      </defs>
      <rect x={1} y={1} width={18} height={18} rx={4} fill={`url(#${id})`} clipPath={`url(#${id}-clip)`} />
      <rect x={1} y={1} width={18} height={18} rx={4} fill="none" stroke="currentColor" strokeOpacity={0.35} />
    </svg>
  );
}

/**
 * Guideline-grid template + size. Same controls in the bottom bar and in its
 * "Settings" overflow menu. The Pixel brush and the Shape Builder both follow
 * whatever template/size is chosen here.
 */
export function GridControls({ className = "", style, testId }: { className?: string; style?: CSSProperties; testId?: string }) {
  const gridSize = useAppStore((s) => s.gridSize);
  const setGridSize = useAppStore((s) => s.setGridSize);
  const gridShape = useAppStore((s) => s.gridShape);
  const setGridShape = useAppStore((s) => s.setGridShape);
  const step = gridSize >= 100 ? 10 : 5;
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ left: number; bottom: number } | null>(null);
  const current = GRID_SHAPES.find((g) => g.id === gridShape) ?? GRID_SHAPES[0];

  useEffect(() => {
    if (!open) return;
    const r = btnRef.current?.getBoundingClientRect();
    if (r) setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - 336)), bottom: window.innerHeight - r.top + 8 });
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className={`fm-inline-field fm-grid-controls ${className}`} style={style} data-testid={testId}>
      <button
        ref={btnRef}
        type="button"
        className="fm-grid-shape-btn"
        onClick={() => setOpen((o) => !o)}
        title="Template grid — brush Pixel dan Shape Builder ikut grid ini"
        aria-haspopup="listbox"
        aria-expanded={open}
        data-testid="grid-shape-select"
      >
        <GridShapeIcon shape={current.id} size={18} />
        <span className="fm-grid-shape-name">{current.label}</span>
        <ChevronDown size={12} />
      </button>
      {open &&
        createPortal(
          <>
            <div className="fm-grid-picker-backdrop" onClick={() => setOpen(false)} />
            <div
              className="fm-grid-picker"
              role="listbox"
              aria-label="Template grid"
              style={pos ? { left: pos.left, bottom: pos.bottom } : undefined}
              data-testid="grid-picker"
            >
              {GRID_SHAPES.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  role="option"
                  aria-selected={g.id === gridShape}
                  className={`fm-grid-picker-item ${g.id === gridShape ? "active" : ""}`}
                  onClick={() => { setGridShape(g.id); setOpen(false); }}
                  data-testid={`grid-shape-${g.id}`}
                >
                  <GridShapeIcon shape={g.id} size={34} />
                  <span>{g.label}</span>
                </button>
              ))}
            </div>
          </>,
          // inside the app root, where the theme colour variables live
          (btnRef.current?.closest(".fm-root") as HTMLElement | null) ?? document.body
        )}
      <button className="fm-icon-btn" onClick={() => setGridSize(gridSize - step)} title="Grid lebih kecil" data-testid="grid-size-down"><Minus size={12} /></button>
      <input
        className="fm-grid-size-input"
        type="number"
        min={GRID_SIZE_MIN}
        max={GRID_SIZE_MAX}
        step={1}
        value={gridSize}
        onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && e.target.value !== "") setGridSize(v); }}
        title="Ukuran grid (unit font)"
        aria-label="Ukuran grid"
        data-testid="grid-size-value"
      />
      <button className="fm-icon-btn" onClick={() => setGridSize(gridSize + step)} title="Grid lebih besar" data-testid="grid-size-up"><Plus size={12} /></button>
    </div>
  );
}
