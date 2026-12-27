import { Volume2, VolumeX, Pause, Play, RotateCcw, Download, Camera, Crosshair, Sun, Shield, Moon } from 'lucide-react';
import type { GameMode, LightingPreset } from '../game/rules';
import type { HudSnapshot } from '../game/engine';

interface GameHudProps {
  hud: HudSnapshot;
  onStart: (mode?: GameMode) => void;
  onModeChange: (mode: GameMode) => void;
  onLightingChange: (preset: LightingPreset) => void;
  onToggleMute: () => void;
  onTogglePause: () => void;
  onToggleBodycam: () => void;
  onTitle: () => void;
  onMoveLane: (delta: number) => void;
  onReload: () => void;
}

const LIGHTING_OPTIONS: Array<{ id: LightingPreset; label: string; icon: typeof Sun }> = [
  { id: 'warm', label: 'دافئ', icon: Sun },
  { id: 'tactical', label: 'تكتيكي', icon: Shield },
  { id: 'night', label: 'ليلي', icon: Moon },
];

export function GameHud({
  hud,
  onStart,
  onModeChange,
  onLightingChange,
  onToggleMute,
  onTogglePause,
  onToggleBodycam,
  onTitle,
  onMoveLane,
  onReload,
}: GameHudProps) {
  const downloadZipUrl = '/api/download-zip';

  // Loading Screen
  if (hud.phase === 'loading') {
    return (
      <div className="fixed inset-0 z-20 flex flex-col items-center justify-center bg-[#0b0d10]/95 text-zinc-100 px-6">
        <svg viewBox="0 0 64 64" className="w-16 h-16 mb-5 text-[#e5a93c]" aria-hidden="true">
          <circle cx="32" cy="32" r="24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeDasharray="6 4" />
          <circle cx="32" cy="32" r="10" fill="none" stroke="currentColor" strokeWidth="2.5" />
          <path d="M32 2v12M32 50v12M2 32h12M50 32h12" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="32" cy="32" r="2.5" fill="currentColor" />
        </svg>
        <h1 className="text-2xl font-bold tracking-tight mb-2">ميدان الرماية التكتيكي</h1>
        {hud.loadError ? (
          <p className="text-sm text-red-400 mt-2">{hud.loadError}</p>
        ) : (
          <div className="w-72 max-w-full mt-3">
            <div className="flex justify-between text-xs text-zinc-400 mb-2 font-mono-num">
              <span>جارٍ تحميل النماذج والأصول ثلاثية الأبعاد</span>
              <span>{hud.loadProgress}%</span>
            </div>
            <div className="w-full h-1.5 bg-zinc-800 overflow-hidden rounded-sm">
              <div
                className="h-full bg-[#e5a93c] transition-transform duration-150 origin-right"
                style={{ transform: `scaleX(${Math.max(0.04, hud.loadProgress / 100)})` }}
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  // Title Screen over Live World Camera Tour
  if (hud.phase === 'title') {
    return (
      <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between">
        {/* Subtle scrim on right edge for crisp Arabic readability without dimming the 3D showcase */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'linear-gradient(270deg, rgba(8,10,13,0.88) 0%, rgba(8,10,13,0.58) 38%, rgba(8,10,13,0.12) 72%, rgba(8,10,13,0.3) 100%)',
          }}
        />

        {/* Top-left quiet action links */}
        <div className="relative z-10 flex items-center justify-end p-6 pointer-events-auto">
          <a
            href={downloadZipUrl}
            download="vanguard-tactical-range.zip"
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-zinc-200 bg-[#14171c]/90 border border-white/15 hover:border-[#e5a93c]/60 hover:text-white transition-colors rounded-sm whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4 text-[#e5a93c]" />
            <span>تحميل المشروع ZIP</span>
          </a>
        </div>

        {/* Main Right-Aligned Editorial Title Lockup */}
        <div className="relative z-10 flex flex-col items-start justify-center px-8 md:px-14 max-w-xl pointer-events-auto">
          <svg viewBox="0 0 88 24" className="w-20 h-6 mb-4 text-[#e5a93c]" aria-hidden="true">
            <rect x="0" y="10" width="26" height="2" fill="currentColor" />
            <circle cx="40" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
            <circle cx="40" cy="11" r="2" fill="currentColor" />
            <rect x="54" y="10" width="34" height="2" fill="currentColor" opacity="0.4" />
          </svg>

          <h1 className="text-4xl md:text-6xl font-extrabold text-white tracking-tight leading-tight hud-shadow">
            ميدان الرماية
            <br />
            <span className="text-[#e5a93c]">التكتيكي</span>
          </h1>

          <div className="flex items-center gap-2 text-sm text-zinc-300 mt-3 mb-7">
            <span>AKS-74U</span>
            <span aria-hidden="true">·</span>
            <span>مسارات إلكترونية متحركة</span>
            <span aria-hidden="true">·</span>
            <span>فيزياء بالستية واقعية</span>
          </div>

          {/* Mode Selection */}
          <div className="flex items-center gap-2 mb-5">
            <button
              type="button"
              onClick={() => onModeChange('range')}
              className={`px-4 py-2 text-sm font-semibold border rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                hud.mode === 'range'
                  ? 'bg-[#e5a93c] text-[#0c0e11] border-[#e5a93c]'
                  : 'bg-[#12151a]/90 text-zinc-200 border-white/15 hover:border-white/35'
              }`}
            >
              ميادين الدقة الحرّة
            </button>
            <button
              type="button"
              onClick={() => onModeChange('drill')}
              className={`px-4 py-2 text-sm font-semibold border rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                hud.mode === 'drill'
                  ? 'bg-[#e5a93c] text-[#0c0e11] border-[#e5a93c]'
                  : 'bg-[#12151a]/90 text-zinc-200 border-white/15 hover:border-white/35'
              }`}
            >
              تحدي الدقة (60 ث)
            </button>
          </div>

          {/* Lighting Selector */}
          <div className="flex items-center gap-1.5 mb-7">
            {LIGHTING_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = hud.lighting === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onLightingChange(opt.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white/15 text-white border-[#e5a93c]/70'
                      : 'bg-[#111419]/85 text-zinc-400 border-white/10 hover:text-zinc-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          {/* Primary Start CTA */}
          <div className="flex items-center gap-4">
            <button
              type="button"
              data-start="true"
              onClick={() => onStart(hud.mode)}
              className="inline-flex items-center gap-3 px-8 py-3.5 text-base font-bold bg-[#e5a93c] hover:bg-[#f0ba54] text-[#0b0d10] rounded-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Crosshair className="w-5 h-5" />
              <span>ابدأ الرماية</span>
            </button>
            {hud.bestScore > 0 && (
              <div className="text-xs text-zinc-300 font-mono-num hud-shadow">
                <div className="text-zinc-400">أعلى نتيجة</div>
                <div className="text-lg font-bold text-white">{hud.bestScore}</div>
              </div>
            )}
          </div>
        </div>

        {/* Single Flat Borderless Control Hint Line */}
        <div
          className="relative z-10 px-8 md:px-14 pb-5 pt-8 text-xs text-zinc-200 hud-shadow"
          style={{
            background: 'linear-gradient(0deg, rgba(6,8,11,0.78) 0%, rgba(6,8,11,0) 100%)',
          }}
        >
          WASD حركة · Shift ركض · C انحناء · Space قفز · كليك يسار/J إطلاق · كليك يمين/E تصويب · H تثبيت النفس · R تعبئة · Q آلي/فردي · F فحص السلاح · T/G مسافة الهدف · B كاميرا
        </div>
      </div>
    );
  }

  // Playing HUD (Unobstructed >= 85% viewport, zero backdrop-blur!)
  if (hud.phase === 'playing') {
    const ammoLow = hud.ammo <= 8;
    const armOffset = hud.spreadPx;

    return (
      <div className="fixed inset-0 z-10 pointer-events-none">
        {/* Top-Right Compact Score & Telemetry Cluster */}
        <div className="absolute top-5 right-6 flex items-center gap-5 px-4 py-2.5 bg-[#0d1015]/84 border border-white/12 rounded-sm">
          <div>
            <div className="text-[11px] text-zinc-400 font-semibold">النقاط</div>
            <div className="text-3xl font-bold text-white font-mono-num leading-none" data-testid="hud-score">
              {hud.score}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-zinc-400 font-semibold">الدقة</div>
            <div className="text-2xl font-bold text-[#e5a93c] font-mono-num leading-none">
              {hud.accuracy}%
            </div>
          </div>
          {hud.mode === 'drill' && (
            <div>
              <div className="text-[11px] text-zinc-400 font-semibold">الوقت</div>
              <div
                className={`text-2xl font-bold font-mono-num leading-none ${
                  hud.timeRemaining <= 10 ? 'text-red-400' : 'text-white'
                }`}
              >
                {hud.timeRemaining}s
              </div>
            </div>
          )}
          <div className="hidden sm:block text-xs text-zinc-300 font-mono-num border-r border-white/12 pr-4">
            <div>مسار {String(hud.activeLaneNumber).padStart(2, '0')} · {hud.activeLaneDistance.toFixed(1)}م</div>
            <div className="text-zinc-400">إصابات: {hud.hits}/{hud.shots}</div>
          </div>
        </div>

        {/* Top-Left Utility Icon Controls */}
        <div className="absolute top-5 left-6 flex items-center gap-2 pointer-events-auto">
          <button
            type="button"
            tabIndex={-1}
            aria-label="تبديل كاميرا الجسد"
            title="كاميرا الجسد [B]"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleBodycam();
            }}
            className={`w-9 h-9 flex items-center justify-center rounded-sm border transition-colors ${
              hud.bodycam
                ? 'bg-[#e5a93c] text-[#0b0d10] border-[#e5a93c]'
                : 'bg-[#101318]/85 text-zinc-200 border-white/15 hover:border-white/40'
            }`}
          >
            <Camera className="w-4 h-4" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label={hud.muted ? 'تشغيل الصوت' : 'كتم الصوت'}
            title="الصوت [M]"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            className="w-9 h-9 flex items-center justify-center rounded-sm border bg-[#101318]/85 text-zinc-200 border-white/15 hover:border-white/40 transition-colors"
          >
            {hud.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label="إيقاف مؤقت"
            title="إيقاف مؤقت [P]"
            onClick={(e) => {
              e.currentTarget.blur();
              onTogglePause();
            }}
            className="w-9 h-9 flex items-center justify-center rounded-sm border bg-[#101318]/85 text-zinc-200 border-white/15 hover:border-white/40 transition-colors"
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>

        {/* Center Dynamic Reticle (hidden during iron-sight ADS) */}
        {!hud.ads && (
          <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none">
            <span
              className="absolute w-0.5 h-2.5 bg-white/95 reticle-tick -translate-x-1/2"
              style={{ top: -(armOffset + 10) }}
            />
            <span
              className="absolute w-0.5 h-2.5 bg-white/95 reticle-tick -translate-x-1/2"
              style={{ top: armOffset }}
            />
            <span
              className="absolute h-0.5 w-2.5 bg-white/95 reticle-tick -translate-y-1/2"
              style={{ left: -(armOffset + 10) }}
            />
            <span
              className="absolute h-0.5 w-2.5 bg-white/95 reticle-tick -translate-y-1/2"
              style={{ left: armOffset }}
            />
            <span className="absolute w-1 h-1 bg-[#e5a93c] rounded-full -translate-x-1/2 -translate-y-1/2" />
          </div>
        )}

        {/* Crisp Hit Marker */}
        {hud.hitMarker !== 'none' && (
          <svg
            viewBox="0 0 32 32"
            className={`fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-8 h-8 pointer-events-none ${
              hud.hitMarker === 'crit' ? 'text-red-500' : 'text-white'
            }`}
            aria-hidden="true"
          >
            <path
              d="M6 6l6 6M26 6l-6 6M6 26l6-6M26 26l-6-6"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          </svg>
        )}

        {/* Fleeting Hit Callout */}
        {hud.lastCallout && (
          <div
            className={`fixed left-1/2 top-[57%] -translate-x-1/2 text-xs font-bold hud-shadow whitespace-nowrap ${
              hud.lastCalloutTone === 'gold'
                ? 'text-[#e5a93c]'
                : hud.lastCalloutTone === 'red'
                  ? 'text-red-400'
                  : 'text-white'
            }`}
          >
            {hud.lastCallout}
          </div>
        )}

        {/* Bottom-Left Compact Target Rail & Reload Quick Controls */}
        <div className="absolute bottom-6 left-6 flex items-center gap-2 pointer-events-auto">
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onMoveLane(-2);
            }}
            className="px-3 py-1.5 text-xs font-semibold bg-[#101318]/85 text-zinc-200 border border-white/15 hover:border-[#e5a93c]/60 rounded-sm whitespace-nowrap"
          >
            تقريب الهدف [G]
          </button>
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onMoveLane(2);
            }}
            className="px-3 py-1.5 text-xs font-semibold bg-[#101318]/85 text-zinc-200 border border-white/15 hover:border-[#e5a93c]/60 rounded-sm whitespace-nowrap"
          >
            إبعاد الهدف [T]
          </button>
        </div>

        {/* Bottom-Right Hero Ammo Cluster */}
        <div className="absolute bottom-6 right-6 text-left px-4 py-2.5 bg-[#0d1015]/84 border border-white/12 rounded-sm" dir="ltr">
          <div className="flex items-baseline gap-2 justify-end">
            <span
              className={`text-4xl font-bold font-mono-num leading-none ${
                hud.ammo === 0 ? 'text-red-400' : ammoLow ? 'text-[#e5a93c]' : 'text-white'
              }`}
              data-testid="hud-ammo"
            >
              {String(hud.ammo).padStart(2, '0')}
            </span>
            <span className="text-lg font-mono-num text-zinc-400">/ {hud.reserve}</span>
          </div>
          <div className="flex items-center gap-2 justify-end text-xs text-zinc-300 mt-1" dir="rtl">
            <span>AKS-74U</span>
            <span aria-hidden="true">·</span>
            <span>{hud.autoFire ? 'آلي' : 'فردي'}</span>
            {hud.reloading && <span className="text-[#e5a93c] font-bold">· تعبئة...</span>}
          </div>
          {hud.ammo === 0 && !hud.reloading && (
            <button
              type="button"
              onClick={onReload}
              className="mt-2 px-3 py-1 text-xs font-bold bg-[#e5a93c] text-[#0b0d10] rounded-sm pointer-events-auto"
            >
              اضغط R للتعبئة
            </button>
          )}
        </div>
      </div>
    );
  }

  // Pause Modal
  if (hud.phase === 'paused') {
    return (
      <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/72 px-4">
        <div className="w-full max-w-md bg-[#12151a] border border-white/15 p-7 rounded-sm shadow-2xl">
          <h2 className="text-2xl font-bold text-white mb-1">إيقاف مؤقت</h2>
          <p className="text-xs text-zinc-400 mb-6">
            النقاط {hud.score} · الدقة {hud.accuracy}% · الإصابات {hud.hits}/{hud.shots}
          </p>

          {/* Lighting switch inside Pause */}
          <div className="mb-6">
            <div className="text-xs text-zinc-400 mb-2">إضاءة الميدان</div>
            <div className="grid grid-cols-3 gap-2">
              {LIGHTING_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = hud.lighting === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onLightingChange(opt.id)}
                    className={`flex items-center justify-center gap-1.5 py-2 text-xs font-semibold border rounded-sm transition-colors ${
                      active
                        ? 'bg-[#e5a93c] text-[#0b0d10] border-[#e5a93c]'
                        : 'bg-[#1a1e25] text-zinc-200 border-white/10 hover:border-white/30'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={onTogglePause}
              className="flex items-center justify-center gap-2 py-2.5 text-sm font-bold bg-[#e5a93c] text-[#0b0d10] hover:bg-[#f0ba54] rounded-sm transition-colors"
            >
              <Play className="w-4 h-4" />
              <span>متابعة الرماية</span>
            </button>
            <button
              type="button"
              onClick={() => onStart(hud.mode)}
              className="flex items-center justify-center gap-2 py-2.5 text-sm font-semibold bg-[#1c2028] text-white border border-white/10 hover:border-white/30 rounded-sm transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              <span>إعادة الجولة</span>
            </button>
            <a
              href={downloadZipUrl}
              download="vanguard-tactical-range.zip"
              className="flex items-center justify-center gap-2 py-2.5 text-sm font-semibold bg-[#1c2028] text-[#e5a93c] border border-[#e5a93c]/30 hover:border-[#e5a93c]/70 rounded-sm transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>تحميل المشروع الكامل ZIP</span>
            </a>
            <button
              type="button"
              onClick={onTitle}
              className="py-2 text-xs text-zinc-400 hover:text-white transition-colors"
            >
              العودة إلى القائمة الرئيسية
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Round Complete / Game Over Modal
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/78 px-4">
      <div className="w-full max-w-md bg-[#12151a] border border-white/15 p-7 rounded-sm shadow-2xl">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h2 className="text-2xl font-bold text-white">انتهت الجولة</h2>
            <p className="text-xs text-zinc-400 mt-0.5">ملخص الأداء والتقييم التكتيكي</p>
          </div>
          <div className="w-12 h-12 flex items-center justify-center border border-[#e5a93c] text-[#e5a93c] text-2xl font-bold font-tactical rounded-sm">
            {hud.rank}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3 mb-7 text-center">
          <div className="bg-[#181c23] p-3 rounded-sm border border-white/5">
            <div className="text-[11px] text-zinc-400">النقاط</div>
            <div className="text-2xl font-bold text-white font-mono-num mt-1">{hud.score}</div>
          </div>
          <div className="bg-[#181c23] p-3 rounded-sm border border-white/5">
            <div className="text-[11px] text-zinc-400">الدقة</div>
            <div className="text-2xl font-bold text-[#e5a93c] font-mono-num mt-1">{hud.accuracy}%</div>
          </div>
          <div className="bg-[#181c23] p-3 rounded-sm border border-white/5">
            <div className="text-[11px] text-zinc-400">الإصابات</div>
            <div className="text-2xl font-bold text-white font-mono-num mt-1">{hud.hits}/{hud.shots}</div>
          </div>
        </div>

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            data-start="true"
            onClick={() => onStart(hud.mode)}
            className="flex items-center justify-center gap-2 py-3 text-sm font-bold bg-[#e5a93c] text-[#0b0d10] hover:bg-[#f0ba54] rounded-sm transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
            <span>جولة جديدة</span>
          </button>
          <a
            href={downloadZipUrl}
            download="vanguard-tactical-range.zip"
            className="flex items-center justify-center gap-2 py-2.5 text-sm font-semibold bg-[#1c2028] text-zinc-200 border border-white/10 hover:border-white/30 rounded-sm transition-colors"
          >
            <Download className="w-4 h-4 text-[#e5a93c]" />
            <span>تحميل المشروع ZIP</span>
          </a>
          <button
            type="button"
            onClick={onTitle}
            className="py-2 text-xs text-zinc-400 hover:text-white transition-colors"
          >
            القائمة الرئيسية
          </button>
        </div>
      </div>
    </div>
  );
}
