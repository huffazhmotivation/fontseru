import { memo } from "react";
import { sbView, useShapeBuilderVersion } from "./shapeBuilder";

/**
 * Canvas overlay of the Shape Builder: filled cells (grid mode) or the
 * regions between the selected objects (object mode), drawn in font space
 * (the group flips Y like the rest of the canvas). The actions (Buat shape,
 * Urungkan, Bersihkan) live in the right panel — see RightPanel.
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
