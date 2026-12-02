import { lazy, Suspense, useEffect, useRef } from "react";
import { useAppStore } from "@/glyph/store";
import { resolveSnapshotDrawOutline, resolveSnapshotGlyphsByStyle } from "@/glyph/drawMode";
import { useKeyboardShortcuts } from "@/hooks/useKeyboardShortcuts";
import { loadProject, saveProject } from "@/glyph/persist";
import { TopBar } from "@/components/TopBar";
import { FloatingToolbar } from "@/components/FloatingToolbar";
import { SketchModeToggle } from "@/components/SketchModeToggle";
import { SketchToolbar } from "@/components/SketchToolbar";
import { SketchRightPanelToggle } from "@/components/SketchRightPanelToggle";
import { MobileDrawerToggles } from "@/components/MobileDrawerToggles";
import { GlyphStepper } from "@/components/GlyphStepper";
import { GlyphSideNav } from "@/components/GlyphSideNav";
import { GlyphNav } from "@/components/GlyphNav";
import { RightPanel } from "@/components/RightPanel";
import { BottomBar } from "@/components/BottomBar";
import { ProductionPreviewBar } from "@/components/ProductionPreviewBar";
import { GlyphCanvas } from "@/editor/GlyphCanvas";
import { GlyphMultiEditCanvas } from "@/editor/GlyphMultiEditCanvas";
import { GlyphViewBar } from "@/components/GlyphViewBar";
import { LoginModal } from "@/components/LoginModal";
import { EmailConfirmedWelcome } from "@/components/EmailConfirmedWelcome";
import { ProUpsellModal } from "@/components/ProUpsellModal";
import { ProductTour } from "@/components/ProductTour/ProductTour";
import { useTimelapseUiStore } from "@/timelapse/timelapseUiStore";
import { useAppModeStore } from "@/mode/appModeStore";
import { DesignStudio } from "@/mode/DesignStudio";
import { TabletPad } from "@/mode/TabletPad";
import { applyTabletAttr } from "@/mode/tablet";
import { copyAndPublish, pasteFromButton } from "@/lib/seruBridge";
import { ChunkErrorBoundary } from "@/components/ChunkErrorBoundary";
import { maybeAutoSnapshot } from "@/glyph/versionHistory";

// Chromium currently has a much more expensive compositing path for
// backdrop-filter over a large, live SVG surface than Safari/Firefox. Keep
// the visual treatment for the other browsers, but let the CSS select a
// cheaper opaque-surface fallback for Chrome/Edge/Opera.
const isChromiumBrowser =
  typeof navigator !== "undefined" &&
  /Chrome|Chromium|Edg\/|OPR\//.test(navigator.userAgent);

// These three overlays are heavy (Test Lab pulls in the whole specimen
// renderer, Trace Image pulls in imagetracerjs, Family Auto-Generate pulls
// in the bold/italic synthesis engine) but are only used occasionally.
// Loading them lazily means their code is not downloaded/parsed/executed
// until the user actually opens that feature, instead of on every app
// load — this is one of the biggest wins for initial load speed.
const loadTestLab = () => import("@/components/TestLab/TestLabOverlay").then((m) => ({ default: m.TestLabOverlay }));
const loadFamily = () => import("@/components/FamilyAutoGenerateOverlay").then((m) => ({ default: m.FamilyAutoGenerateOverlay }));
const loadTrace = () => import("@/components/TraceImage/TraceImageOverlay").then((m) => ({ default: m.TraceImageOverlay }));
const loadFeatureBuilder = () => import("@/components/FeatureBuilder/FeatureBuilderOverlay").then((m) => ({ default: m.FeatureBuilderOverlay }));
const loadTimelapse = () => import("@/timelapse/TimelapseOverlay").then((m) => ({ default: m.TimelapseOverlay }));
const TestLabOverlay = lazy(loadTestLab);
const FamilyAutoGenerateOverlay = lazy(loadFamily);
const TraceImageOverlay = lazy(loadTrace);
const FeatureBuilderOverlay = lazy(loadFeatureBuilder);
const TimelapseOverlay = lazy(loadTimelapse);

/**
 * Unduh + parse kelima overlay saat app sudah menganggur (±1,5 dtk setelah tampil), BUKAN saat tombolnya
 * diklik. Dulu klik pertama Test Lab / Feature Builder / Family / Timelapse harus mengunduh & mengeksekusi
 * chunk-nya dulu sambil layar tidak berubah sama sekali — di iPad itu terasa "tombol tidak responsif / delay".
 * Satu per satu (diselingi jeda) supaya tidak menyumbat thread utama.
 */
function warmOverlays() {
  const loaders = [loadFeatureBuilder, loadTestLab, loadFamily, loadTimelapse, loadTrace];
  let i = 0;
  const next = () => {
    const l = loaders[i++];
    if (!l) return;
    l().catch(() => {}).finally(() => window.setTimeout(next, 250));
  };
  next();
}

// The Motion Font Studio engine is a large, self-contained module that most
// font-editing sessions never touch — load it lazily so its code is only
// fetched the first time the user switches into Motion mode.
const MotionStudio = lazy(() => import("@/motion/MotionStudio"));

/** Hapus dari tombol tablet: node terpilih bila ada, selain itu objek terpilih (sama dengan menu klik-kanan). */
function deleteSelection() {
  const st = useAppStore.getState();
  if (st.selectedNodes?.length) st.deleteSelectedNodes();
  else st.deleteSelectedObjects();
}

export default function App() {
  const theme = useAppStore((s) => s.theme);
  const sketchMode = useAppStore((s) => s.sketchMode);
  const sketchRightPanelOpen = useAppStore((s) => s.sketchRightPanelOpen);
  const mobileNavOpen = useAppStore((s) => s.mobileNavOpen);
  const mobilePanelOpen = useAppStore((s) => s.mobilePanelOpen);
  const closeMobilePanels = useAppStore((s) => s.closeMobilePanels);
  const testLabOpen = useAppStore((s) => s.testLabOpen);
  const familyOpen = useAppStore((s) => s.familyOpen);
  const traceOpen = useAppStore((s) => s.traceOpen);
  const featureBuilderOpen = useAppStore((s) => s.featureBuilderOpen);
  const timelapseOpen = useTimelapseUiStore((s) => s.open);
  // Multi Glyph Canvas. Sketch Mode (pen/tablet gestures, sketch toolbar)
  // now works on every canvas surface — Single, Multi and Drawing — so
  // `overviewMode` / `drawMode` no longer depend on it; they are the flags
  // the whole layout below keys off. Type Mode renders on
  // this same multi-glyph surface (GlyphMultiEditCanvas), just laid out
  // as running text via a "flow" layout instead of a grid — see
  // editor/multiEditLayout.ts's computeSentenceLayout.
  const editorMode = useAppStore((s) => s.editorMode);
  const overviewMode = editorMode === "multi";
  const drawMode = editorMode === "draw";
  const appMode = useAppModeStore((s) => s.appMode);
  useKeyboardShortcuts();
  useEffect(() => { applyTabletAttr(); }, []);
  useEffect(() => {
    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const id = window.setTimeout(() => (ric ? ric(warmOverlays, { timeout: 3000 }) : warmOverlays()), 1500);
    return () => clearTimeout(id);
  }, []);

  // Once a heavy overlay has been opened for the first time, keep mounting
  // it forever afterwards (its own internal `if (!open) return null` hides
  // it) so in-progress state like typed preview text or trace settings
  // survives closing/reopening, exactly like before this change — the only
  // difference is its code is not fetched until the first open.
  const testLabEverOpened = useRef(false);
  const familyEverOpened = useRef(false);
  const traceEverOpened = useRef(false);
  const featureBuilderEverOpened = useRef(false);
  const timelapseEverOpened = useRef(false);
  if (testLabOpen) testLabEverOpened.current = true;
  if (familyOpen) familyEverOpened.current = true;
  if (traceOpen) traceEverOpened.current = true;
  if (featureBuilderOpen) featureBuilderEverOpened.current = true;
  if (timelapseOpen) timelapseEverOpened.current = true;

  const hydratedRef = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Restore the saved project from IndexedDB on first mount.
  useEffect(() => {
    let cancelled = false;
    // A failed read (DB blocked by another window, transient I/O error) is
    // retried; if it keeps failing autosave stays OFF, so the stored project
    // is never overwritten by the default glyph set.
    const loadWithRetry = async (): Promise<Awaited<ReturnType<typeof loadProject>>> => {
      for (let attempt = 0; ; attempt++) {
        try {
          return await loadProject();
        } catch (err) {
          if (attempt >= 2 || cancelled) throw err;
          await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        }
      }
    };
    loadWithRetry().catch((err) => {
      console.error("FontSeru: gagal memuat proyek tersimpan; autosave dinonaktifkan agar data lama tidak tertimpa.", err);
      return undefined;
    }).then((snap) => {
      if (cancelled || snap === undefined) return;
      if (snap?.glyphs) useAppStore.getState().hydrate({
        glyphs: snap.glyphs,
        glyphsByStyle: snap.glyphsByStyle,
        fontStyle: snap.fontStyle,
        customFamilies: snap.customFamilies,
        fontName: snap.fontName,
        fontInfo: snap.fontInfo,
        exportInfo: snap.exportInfo,
        metrics: snap.metrics,
        kerningPairs: snap.kerningPairs,
        kerningManual: snap.kerningManual,
        kerningOverridesByStyle: snap.kerningOverridesByStyle,
        kerningOverrideManualByStyle: snap.kerningOverrideManualByStyle,
        wordSpacingOverridesByStyle: snap.wordSpacingOverridesByStyle,
        featureConfig: snap.featureConfig,
        kerningReviewed: snap.kerningReviewed,
        activeChar: snap.activeChar,
        editorMode: snap.editorMode,
        drawOutline: snap.drawOutline,
        drawTargetChar: snap.drawTargetChar,
        drawClearAfterApply: snap.drawClearAfterApply,
      });
      hydratedRef.current = true;
    });
    return () => { cancelled = true; };
  }, []);

  // Persist glyphs + font name (debounced) whenever they change, and flush
  // immediately when the tab is hidden/closed so a quick reload can't lose work.
  useEffect(() => {
    // Only write when something actually changed since the last save —
    // switching tabs/windows used to rewrite the project every time.
    let dirty = false;
    const flush = () => {
      if (!hydratedRef.current || !dirty) return;
      dirty = false;
      if (saveTimer.current) clearTimeout(saveTimer.current);
      const state = useAppStore.getState();
      const glyphsByStyle = resolveSnapshotGlyphsByStyle(state);
      const drawOutline = resolveSnapshotDrawOutline(state);
      saveProject({
        glyphs: glyphsByStyle.regular,
        glyphsByStyle,
        fontStyle: state.fontStyle,
        customFamilies: state.customFamilies,
        fontName: state.fontName,
        fontInfo: state.fontInfo,
        exportInfo: state.exportInfo,
        metrics: state.metrics,
        kerningPairs: state.kerningPairs,
        kerningManual: state.kerningManual,
        kerningOverridesByStyle: state.kerningOverridesByStyle,
        kerningOverrideManualByStyle: state.kerningOverrideManualByStyle,
        wordSpacingOverridesByStyle: state.wordSpacingOverridesByStyle,
        featureConfig: state.featureConfig,
        kerningReviewed: state.kerningReviewed,
        activeChar: state.drawStash ? state.drawStash.activeChar : state.activeChar,
        editorMode: state.editorMode,
        drawOutline,
        drawTargetChar: state.drawTargetChar,
        drawClearAfterApply: state.drawClearAfterApply,
      });
    };
    const unsub = useAppStore.subscribe((state, prev) => {
      if (!hydratedRef.current) return;
      // Only the project data is persisted. Pan/zoom/hover/selection and the
      // like change the store constantly and must not queue a save (nor keep
      // pushing an already-queued one further away).
      if (
        state.glyphsByStyle === prev.glyphsByStyle &&
        state.fontStyle === prev.fontStyle &&
        state.customFamilies === prev.customFamilies &&
        state.fontName === prev.fontName &&
        state.fontInfo === prev.fontInfo &&
        state.exportInfo === prev.exportInfo &&
        state.metrics === prev.metrics &&
        state.kerningPairs === prev.kerningPairs &&
        state.kerningManual === prev.kerningManual &&
        state.kerningOverridesByStyle === prev.kerningOverridesByStyle &&
        state.kerningOverrideManualByStyle === prev.kerningOverrideManualByStyle &&
        state.wordSpacingOverridesByStyle === prev.wordSpacingOverridesByStyle &&
        state.featureConfig === prev.featureConfig &&
        state.kerningReviewed === prev.kerningReviewed &&
        state.editorMode === prev.editorMode &&
        state.drawOutline === prev.drawOutline &&
        state.drawTargetChar === prev.drawTargetChar &&
        state.drawClearAfterApply === prev.drawClearAfterApply
      ) {
        return;
      }
      dirty = true;
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(flush, 350);
    });
    const onHide = () => { if (document.visibilityState === "hidden") flush(); };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flush);
    return () => {
      unsub();
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", flush);
    };
  }, []);

  // Riwayat versi: snapshot otomatis tiap 5 menit bila ada perubahan (DB terpisah, tidak menyentuh autosave).
  useEffect(() => {
    const id = window.setInterval(() => { if (hydratedRef.current) maybeAutoSnapshot(); }, 5 * 60 * 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    // Safari (macOS) renders its native overlay scrollbar's colour from the
    // `color-scheme` CSS property, not from ::-webkit-scrollbar-thumb — that
    // custom styling only kicks in when the system is set to "always show
    // scrollbars". Without this, the overlay scrollbar stays light/white in
    // dark mode no matter how the webkit pseudo-elements are styled.
    document.documentElement.style.colorScheme = theme === "dark" ? "dark" : "light";
  }, [theme]);

  // Motion mode: hand the whole screen over to the Motion Font Studio engine.
  // The font project state above keeps living/persisting in the background
  // (all hooks already ran), so switching back to Font mode restores it
  // untouched. The ModeTabs switcher is rendered inside the Motion top bar.
  // DesignSeru is preloaded in the background (see DesignStudio) so switching
  // to Design mode is instant instead of waiting on a cold iframe load.
  const designHost = <DesignStudio active={appMode === "design"} theme={theme} />;
  if (appMode === "design") return <>{null}{designHost}</>;
  if (appMode === "motion") {
    return (
      <>
        <ChunkErrorBoundary label="Mode Motion">
          <Suspense fallback={<div className="fm-motion-loading">Memuat Mode Motion…</div>}>
            <MotionStudio />
          </Suspense>
        </ChunkErrorBoundary>
        {designHost}
      </>
    );
  }

  return (
    <>
    <div
      className="fm-root"
      data-theme={theme}
      data-browser={isChromiumBrowser ? "chromium" : "other"}
      data-sketch-mode={sketchMode ? "true" : "false"}
      data-sketch-panel-open={sketchRightPanelOpen ? "true" : "false"}
      data-mobile-nav-open={mobileNavOpen ? "true" : "false"}
      data-mobile-panel-open={mobilePanelOpen ? "true" : "false"}
    >
      <TopBar />
      <div className="fm-body">
        <GlyphNav />
        <div className="fm-canvas-wrap">
          <div className="fm-canvas-area" data-editor-mode={overviewMode || drawMode ? editorMode : "single"}>
            {/* Exactly one canvas surface is mounted at a time. Both read
                the same glyph map from the store, and all view state
                (single: zoom/pan — multi: overviewZoom/overviewScroll)
                lives in the store too, so switching back and forth never
                loses either surface's position or any glyph data. */}
            {overviewMode ? <GlyphMultiEditCanvas /> : <GlyphCanvas />}
            {/* The multi surface is now a real drawing board, so it needs
                the same tool palette the single canvas has — Pen/Pencil/
                Brush/Node/Select all act on whichever cell you point at. */}
            <FloatingToolbar />
            {/* The Single / Multi / Drawing switch stays available while
                sketching so every surface can be sketched on. */}
            <GlyphViewBar />
            {/* iPad / tablet: Salin · Tempel · Hapus + Shift · Alt · Cmd di pojok kiri bawah kanvas */}
            <TabletPad
              onCopy={copyAndPublish}
              onPaste={() => void pasteFromButton()}
              onDelete={deleteSelection}
            />
            <SketchModeToggle />
            {sketchMode && <SketchToolbar />}
            {/* Multi shows every glyph at once, so only Single and Drawing
                (where it picks the target glyph) need the stepper. */}
            {sketchMode && !overviewMode && <GlyphStepper />}
            {sketchMode && <SketchRightPanelToggle />}
            {!sketchMode && !overviewMode && !drawMode && <GlyphSideNav />}
            {!sketchMode && <MobileDrawerToggles />}
          </div>
          <ProductionPreviewBar />
          <BottomBar />
        </div>
        <RightPanel />
        {/* Tap-outside-to-close scrim for the mobile drawer versions of
            GlyphNav/RightPanel (see .fm-mobile-backdrop in app.css). Only
            ever visible below the mobile breakpoint when a drawer is open;
            harmless and invisible otherwise. */}
        {(mobileNavOpen || mobilePanelOpen) && (
          <div className="fm-mobile-backdrop" onClick={closeMobilePanels} aria-hidden="true" />
        )}
      </div>
      <ChunkErrorBoundary>
        <Suspense fallback={<div className="fs-overlay-loading" role="status" aria-live="polite"><i /></div>}>
          {testLabEverOpened.current && <TestLabOverlay />}
          {familyEverOpened.current && <FamilyAutoGenerateOverlay />}
          {traceEverOpened.current && <TraceImageOverlay />}
          {featureBuilderEverOpened.current && <FeatureBuilderOverlay />}
          {timelapseEverOpened.current && <TimelapseOverlay />}
        </Suspense>
      </ChunkErrorBoundary>
      <LoginModal />
      <ProductTour />
      <EmailConfirmedWelcome />
      <ProUpsellModal />
    </div>
    {designHost}
    </>
  );
}
