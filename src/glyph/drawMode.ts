import type { FontStyle, Glyph, GlyphFamily, GlyphMap } from "@/types/glyph";
import type { GlyphOutline } from "@/types/geometry";
import { emptyOutline } from "@/types/geometry";

/**
 * Drawing Mode scratch glyph.
 *
 * Drawing Mode is a free canvas, not a glyph: you sketch a shape first and
 * decide afterwards which glyph it becomes. To reuse every existing tool
 * (brush, pen, shapes, node editing, undo) unchanged, the sketch lives in
 * the active style's glyph map under this reserved key for as long as the
 * mode is open. It is removed from `glyphs` when the mode closes, stripped by
 * `withoutDrawGlyph` from font glyph maps (so it never enters QA or exported
 * TTF/OTF files), and persisted separately on `editor.drawOutline` for local
 * autosave, version history, `.fs` files, and Cloud storage.
 */
export const DRAW_CHAR = "";
export const DRAW_UNICODE = 0xf8fe;

export function makeDrawGlyph(outline: GlyphOutline, upm: number): Glyph {
  return {
    char: DRAW_CHAR,
    unicode: DRAW_UNICODE,
    category: "symbols",
    advanceWidth: upm,
    lsb: 0,
    rsb: 0,
    outline,
    components: [],
  };
}

export function emptyDrawGlyph(upm: number): Glyph {
  return makeDrawGlyph(emptyOutline(), upm);
}

/** Validates an incoming persisted Drawing Mode outline; returns undefined if absent/invalid. */
export function normalizeDrawOutline(raw: unknown): GlyphOutline | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const objects = (raw as { objects?: unknown }).objects;
  if (!Array.isArray(objects)) return undefined;
  return { objects: objects as GlyphOutline["objects"] };
}

/**
 * Resolves the live Drawing Mode sketch outline for project snapshots
 * (Cloud save, `.fs` save, IndexedDB autosave, version history) without
 * interrupting any in-progress pen/node gesture.
 */
export function resolveSnapshotDrawOutline(state: {
  editorMode: string;
  glyphs: GlyphMap;
  drawOutline: GlyphOutline;
  activeChar: string;
  liveOutline: GlyphOutline | null;
}): GlyphOutline {
  if (state.editorMode === "draw") {
    if (state.activeChar === DRAW_CHAR && state.liveOutline !== null) {
      return state.liveOutline;
    }
    return state.glyphs[DRAW_CHAR]?.outline ?? state.drawOutline;
  }
  return state.drawOutline;
}

/**
 * Resolves `glyphsByStyle` with any unfinalized `liveOutline` overlaid onto
 * the active real glyph and with `DRAW_CHAR` stripped from all styles.
 */
export function resolveSnapshotGlyphsByStyle(state: {
  glyphsByStyle: GlyphFamily;
  fontStyle: FontStyle;
  activeChar: string;
  liveOutline: GlyphOutline | null;
}): GlyphFamily {
  let family = familyWithoutDrawGlyph(state.glyphsByStyle);
  if (state.liveOutline !== null && state.activeChar !== DRAW_CHAR) {
    const styleMap = family[state.fontStyle];
    const target = styleMap?.[state.activeChar];
    if (styleMap && target) {
      family = {
        ...family,
        [state.fontStyle]: {
          ...styleMap,
          [state.activeChar]: { ...target, outline: state.liveOutline },
        },
      };
    }
  }
  return family;
}

/** Same map when the scratch key is absent (the common case — no copy). */
export function withoutDrawGlyph(map: GlyphMap): GlyphMap {
  if (!(DRAW_CHAR in map)) return map;
  const { [DRAW_CHAR]: _scratch, ...rest } = map;
  return rest;
}

export function familyWithoutDrawGlyph<T extends Record<string, GlyphMap>>(family: T): T {
  let out: Record<string, GlyphMap> | null = null;
  for (const style of Object.keys(family)) {
    const map = family[style];
    if (!map) continue;
    const clean = withoutDrawGlyph(map);
    if (clean !== map) {
      if (!out) out = { ...family };
      out[style] = clean;
    }
  }
  return (out ?? family) as T;
}
