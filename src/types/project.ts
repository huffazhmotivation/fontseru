import type { BrushSettings } from "./brush";
import type { ExportInfoDraft, FontInfo, FontMetrics } from "./font";
import type { GlyphOutline } from "./geometry";
import type { CustomFamily, FontStyle, GlyphFamily, GlyphMap } from "./glyph";
import type { EditorMode } from "./glyphView";
import type { KerningManualFlags, KerningPairs, KerningOverridesByStyle, KerningOverrideManualByStyle, WordSpacingOverridesByStyle } from "./kerning";
import type { FeatureBuilderConfig } from "./opentypeFeatures";

export const FONTSERU_PROJECT_FORMAT = "fontseru-project" as const;
export const FONTSERU_PROJECT_VERSION = 1 as const;

export interface FontSeruProjectV1 {
  format: typeof FONTSERU_PROJECT_FORMAT;
  version: typeof FONTSERU_PROJECT_VERSION;
  appVersion: string;
  savedAt: string;
  font: {
    name: string;
    info: FontInfo;
    metrics: FontMetrics;
    /** Regular glyph map kept for backward compatibility with older .fs files. */
    glyphs: GlyphMap;
    glyphsByStyle?: GlyphFamily;
    /** Custom Glyph tabs beyond Regular/Bold/Italic. Optional so older .fs files without this field still open fine. */
    customFamilies?: CustomFamily[];
    kerningPairs: KerningPairs;
    kerningManual: KerningManualFlags;
    /** Optional additive family-kerning fields keep v1 projects backward compatible. */
    kerningOverridesByStyle?: KerningOverridesByStyle;
    kerningOverrideManualByStyle?: KerningOverrideManualByStyle;
    /** Optional sparse per-style word spacing layer; absent means every
     * style still inherits the shared metrics.wordSpacing. Optional so
     * older .fs files without this field still open fine. */
    wordSpacingOverridesByStyle?: WordSpacingOverridesByStyle;
    /** OpenType Feature Builder config. Optional so older .fs files without
     * this field still open fine. */
    featureConfig?: FeatureBuilderConfig;
    /** Test Lab Kerning Dictionary "Sudah OK" marks (`${context}|${pairKey}`).
     * Optional so older .fs files without it still open fine. */
    kerningReviewed?: Record<string, true>;
    /** Raw Export-dialog form (Font Info + License Info) saved via "Save
     * Info" so it stays attached to the project. Optional so older .fs files
     * without it still open fine. */
    exportInfo?: ExportInfoDraft;
  };
  editor: {
    activeChar: string;
    fontStyle?: FontStyle;
    /** Active canvas surface ("single" | "multi" | "draw") when saved. Optional for backward compatibility. */
    editorMode?: EditorMode;
    /** Free-canvas Drawing Mode artwork preserved across local and Cloud project saves without polluting font.glyphs. */
    drawOutline?: GlyphOutline;
    /** Target glyph selected in Drawing Mode, if any. */
    drawTargetChar?: string | null;
    /** "Auto-bersihkan" preference in Drawing Mode. */
    drawClearAfterApply?: boolean;
    gridSize: number;
    gridShape?: "square" | "triangle" | "hexagon" | "octagon" | "circle" | "cross" | "diamond";
    showGrid: boolean;
    showGuides: boolean;
    /** Optional so older .fs files without this field still open fine. */
    snapEnabled?: boolean;
    ghost: { enabled: boolean; mode?: "sample" | "family" | "image"; opacity: number; scale: number; offsetX: number; offsetY: number; imageSrc?: string | null; imageAspect?: number };
    brush: BrushSettings;
  };
}

export type FontSeruProject = FontSeruProjectV1;
