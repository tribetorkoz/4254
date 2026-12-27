import { useCallback, useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { VanguardRangeEngine, type HudSnapshot } from './game/engine';
import { DRILL_DURATION_SEC, INITIAL_RESERVE, MAG_SIZE, type GameMode, type LightingPreset } from './game/rules';

const INITIAL_HUD: HudSnapshot = {
  phase: 'loading',
  mode: 'range',
  lighting: 'warm',
  loadProgress: 0,
  loadError: null,
  pointerLocked: false,
  ammo: MAG_SIZE,
  reserve: INITIAL_RESERVE,
  autoFire: true,
  reloading: false,
  ads: false,
  holdingBreath: false,
  bodycam: false,
  muted: false,
  score: 0,
  bestScore: 0,
  shots: 0,
  hits: 0,
  accuracy: 0,
  activeLaneDistance: 9.0,
  activeLaneNumber: 1,
  timeRemaining: DRILL_DURATION_SEC,
  hitMarker: 'none',
  spreadPx: 14,
  lastCallout: '',
  lastCalloutTone: 'white',
  rank: 'D',
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<VanguardRangeEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const engine = new VanguardRangeEngine(el, (snap) => {
      setHud(snap);
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleStart = useCallback((mode?: GameMode) => {
    engineRef.current?.startGame(mode);
  }, []);

  const handleModeChange = useCallback((mode: GameMode) => {
    engineRef.current?.setMode(mode);
  }, []);

  const handleLightingChange = useCallback((preset: LightingPreset) => {
    engineRef.current?.setLighting(preset);
  }, []);

  const handleToggleMute = useCallback(() => {
    engineRef.current?.toggleMute();
  }, []);

  const handleTogglePause = useCallback(() => {
    engineRef.current?.togglePause();
  }, []);

  const handleToggleBodycam = useCallback(() => {
    engineRef.current?.toggleBodycam();
  }, []);

  const handleTitle = useCallback(() => {
    engineRef.current?.returnToTitle();
  }, []);

  const handleMoveLane = useCallback((delta: number) => {
    engineRef.current?.moveActiveLane(delta);
  }, []);

  const handleReload = useCallback(() => {
    engineRef.current?.triggerReload();
  }, []);

  return (
    <main className="relative w-full h-full overflow-hidden bg-[#0b0d10]">
      {/* Isolated WebGL canvas container — never torn down on HUD updates */}
      <div ref={mountRef} className="w-full h-full" />

      <GameHud
        hud={hud}
        onStart={handleStart}
        onModeChange={handleModeChange}
        onLightingChange={handleLightingChange}
        onToggleMute={handleToggleMute}
        onTogglePause={handleTogglePause}
        onToggleBodycam={handleToggleBodycam}
        onTitle={handleTitle}
        onMoveLane={handleMoveLane}
        onReload={handleReload}
      />
    </main>
  );
}
