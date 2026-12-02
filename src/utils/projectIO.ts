import { familyWithoutDrawGlyph, normalizeDrawOutline, withoutDrawGlyph } from "@/glyph/drawMode";
import type { ExportInfoDraft, FontInfo, FontMetrics } from "@/types/font";
import type { GlyphOutline } from "@/types/geometry";
import type { CustomFamily, FontStyle, GlyphFamily, GlyphMap } from "@/types/glyph";
import type { EditorMode } from "@/types/glyphView";
import type { KerningManualFlags, KerningPairs, KerningOverridesByStyle, KerningOverrideManualByStyle, WordSpacingOverridesByStyle } from "@/types/kerning";
import type { GridShape } from "@/editor/gridGeometry";
import type { BrushSettings } from "@/types/brush";
import type { FeatureBuilderConfig } from "@/types/opentypeFeatures";
import {
  FONTSERU_PROJECT_FORMAT,
  FONTSERU_PROJECT_VERSION,
  type FontSeruProject,
} from "@/types/project";

export interface ProjectSource {
  fontName: string;
  fontInfo: FontInfo;
  metrics: FontMetrics;
  /** Regular glyphs for backward-compatible project readers. */
  glyphs: GlyphMap;
  glyphsByStyle?: GlyphFamily;
  fontStyle?: FontStyle;
  customFamilies?: CustomFamily[];
  kerningPairs: KerningPairs;
  kerningManual: KerningManualFlags;
  kerningOverridesByStyle?: KerningOverridesByStyle;
  kerningOverrideManualByStyle?: KerningOverrideManualByStyle;
  wordSpacingOverridesByStyle?: WordSpacingOverridesByStyle;
  featureConfig?: FeatureBuilderConfig;
  kerningReviewed?: Record<string, true>;
  exportInfo?: ExportInfoDraft;
  activeChar: string;
  editorMode?: EditorMode;
  drawOutline?: GlyphOutline;
  drawTargetChar?: string | null;
  drawClearAfterApply?: boolean;
  gridSize: number;
  gridShape?: GridShape;
  showGrid: boolean;
  showGuides: boolean;
  snapEnabled: boolean;
  ghost: { enabled: boolean; mode: "sample" | "family" | "image"; opacity: number; scale: number; offsetX: number; offsetY: number; imageSrc?: string | null; imageAspect?: number };
  brush: BrushSettings;
}

export function createFontSeruProject(source: ProjectSource): FontSeruProject {
  // Store glyph/vector graphs are already immutable; building the envelope
  // directly (instead of running a redundant JSON.stringify + JSON.parse pass
  // before the caller's own serializer) avoids blocking the main thread twice
  // on large or brush-heavy projects.
  const cleanByStyle = source.glyphsByStyle ? familyWithoutDrawGlyph(source.glyphsByStyle) : undefined;
  const cleanRegular = cleanByStyle?.regular ?? withoutDrawGlyph(source.glyphs);
  const hasDrawInk = Boolean(source.drawOutline && source.drawOutline.objects.length > 0);
  return {
    format: FONTSERU_PROJECT_FORMAT,
    version: FONTSERU_PROJECT_VERSION,
    appVersion: "0.9.13",
    savedAt: new Date().toISOString(),
    font: {
      name: source.fontName,
      info: source.fontInfo,
      metrics: source.metrics,
      glyphs: cleanRegular,
      glyphsByStyle: cleanByStyle,
      customFamilies: source.customFamilies,
      kerningPairs: source.kerningPairs,
      kerningManual: source.kerningManual,
      kerningOverridesByStyle: source.kerningOverridesByStyle,
      kerningOverrideManualByStyle: source.kerningOverrideManualByStyle,
      wordSpacingOverridesByStyle: source.wordSpacingOverridesByStyle,
      featureConfig: source.featureConfig,
      kerningReviewed: source.kerningReviewed,
      exportInfo: source.exportInfo,
    },
    editor: {
      activeChar: source.activeChar,
      fontStyle: source.fontStyle,
      editorMode: source.editorMode && source.editorMode !== "single" ? source.editorMode : (hasDrawInk ? "single" : undefined),
      drawOutline: hasDrawInk ? source.drawOutline : undefined,
      drawTargetChar: source.drawTargetChar ?? undefined,
      drawClearAfterApply: source.drawClearAfterApply === false ? false : undefined,
      gridSize: source.gridSize,
      gridShape: source.gridShape,
      showGrid: source.showGrid,
      showGuides: source.showGuides,
      snapEnabled: source.snapEnabled,
      ghost: source.ghost,
      brush: source.brush,
    },
  };
}

export function serializeFontSeruProject(project: FontSeruProject): string {
  return JSON.stringify(project, null, 2);
}

export function parseFontSeruProject(text: string): FontSeruProject {
  const data = JSON.parse(text) as Partial<FontSeruProject> & Record<string, unknown>;
  if (data.format !== FONTSERU_PROJECT_FORMAT) throw new Error("Not a FontSeru .fs project.");
  if (data.version !== 1) throw new Error(`Unsupported FontSeru project version: ${String(data.version)}`);
  if (!data.font || !data.editor) throw new Error("Incomplete FontSeru project.");
  if ("drawOutline" in data.editor) {
    data.editor.drawOutline = normalizeDrawOutline(data.editor.drawOutline);
  }
  return data as FontSeruProject;
}

export function safeProjectBaseName(value: string): string {
  const trimmed = value.trim().replace(/\.(fs|ttf|otf)$/i, "");
  return (trimmed || "Untitled-Font").replace(/[\\/:*?"<>|]+/g, "-");
}

export function safeFontFileBaseName(value: string): string {
  const trimmed = value.trim().replace(/\.(fs|ttf|otf)$/i, "");
  const ascii = trimmed.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  const safe = ascii
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-_.]+|[-_.]+$/g, "");
  return safe || "Untitled-Font";
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadProject(project: FontSeruProject, filename: string): void {
  downloadBlob(
    new Blob([serializeFontSeruProject(project)], { type: "application/octet-stream" }),
    `${safeProjectBaseName(filename)}.fs`,
  );
}
