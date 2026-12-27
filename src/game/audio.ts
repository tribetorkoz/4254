/**
 * Hybrid Real-Sample + Procedural Web Audio Engine.
 *
 * Loads 16 authentic 44.1 kHz MP3 recordings (/audio/*.mp3) covering AKS-74U
 * gunfire, reload Foley, draw/switch clacks, concrete footsteps, metallic
 * ricochets, glass/stone/paper impacts, and supersonic bullet whiz, layered
 * over convolution indoor concrete range reverb + millisecond-accurate
 * mechanical transients matched directly to ak74u.glb bone keyframes.
 */

type SampleKey =
  | 'fire'
  | 'fireBody'
  | 'reload'
  | 'switch'
  | 'step1'
  | 'step2'
  | 'ricochet1'
  | 'ricochet2'
  | 'ricochet3'
  | 'metal1'
  | 'metal2'
  | 'stone1'
  | 'stone2'
  | 'paper1'
  | 'glass1'
  | 'whiz1';

const SAMPLE_URLS: Record<SampleKey, string> = {
  fire: '/audio/aks74u_fire.mp3',
  fireBody: '/audio/ak_body_fire.mp3',
  reload: '/audio/aks74u_reload.mp3',
  switch: '/audio/aks74u_switch.mp3',
  step1: '/audio/step_1.mp3',
  step2: '/audio/step_2.mp3',
  ricochet1: '/audio/ricochet_1.mp3',
  ricochet2: '/audio/ricochet_2.mp3',
  ricochet3: '/audio/ricochet_3.mp3',
  metal1: '/audio/metal_hit_1.mp3',
  metal2: '/audio/metal_hit_2.mp3',
  stone1: '/audio/stone_hit_1.mp3',
  stone2: '/audio/stone_hit_2.mp3',
  paper1: '/audio/paper_hit_1.mp3',
  glass1: '/audio/glass_hit_1.mp3',
  whiz1: '/audio/whiz_1.mp3',
};

export class TacticalAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private reverbNode: ConvolverNode | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private buffers = new Map<SampleKey, AudioBuffer>();
  private loadingStarted = false;
  private muted = false;
  private stepToggle = false;
  private pendingTimers: number[] = [];

  public unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    const sr = this.ctx.sampleRate;

    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -11;
    this.compressor.knee.value = 16;
    this.compressor.ratio.value = 6;
    this.compressor.attack.value = 0.002;
    this.compressor.release.value = 0.14;

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.92;
    this.compressor.connect(this.masterGain).connect(this.ctx.destination);

    // 1.2s white noise buffer for mechanical transient layers & room tail
    this.noiseBuffer = this.ctx.createBuffer(1, sr * 1.2, sr);
    const nData = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < nData.length; i++) {
      nData[i] = Math.random() * 2 - 1;
    }

    // Synthetic indoor concrete range impulse response (tight early slap + smooth hall decay)
    const irLen = Math.floor(sr * 1.08);
    const ir = this.ctx.createBuffer(2, irLen, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < irLen; i++) {
        const t = i / irLen;
        const earlySlap = i < sr * 0.095 && i % 410 < 5 ? 2.1 : 1.0;
        const midFlutter = i > sr * 0.12 && i < sr * 0.25 && i % 1620 < 4 ? 1.45 : 1.0;
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 4.6) * earlySlap * midFlutter;
      }
    }

    this.reverbNode = this.ctx.createConvolver();
    this.reverbNode.buffer = ir;
    const wetGain = this.ctx.createGain();
    wetGain.gain.value = 0.36;
    this.reverbNode.connect(wetGain).connect(this.compressor);

    // Subtle concrete range HVAC hum
    const ambSrc = this.ctx.createBufferSource();
    ambSrc.buffer = this.noiseBuffer;
    ambSrc.loop = true;
    const ambFilter = this.ctx.createBiquadFilter();
    ambFilter.type = 'lowpass';
    ambFilter.frequency.value = 175;
    const ambGain = this.ctx.createGain();
    ambGain.gain.value = 0.025;
    ambSrc.connect(ambFilter).connect(ambGain).connect(this.compressor);
    ambSrc.start();

    if (!this.loadingStarted) {
      this.loadingStarted = true;
      void this.preloadAllSamples();
    }
  }

  private async preloadAllSamples(): Promise<void> {
    if (!this.ctx) return;
    const entries = Object.entries(SAMPLE_URLS) as Array<[SampleKey, string]>;
    await Promise.all(
      entries.map(async ([key, url]) => {
        try {
          const res = await fetch(url);
          if (!res.ok || !this.ctx) return;
          const arr = await res.arrayBuffer();
          const decoded = await this.ctx.decodeAudioData(arr);
          this.buffers.set(key, decoded);
        } catch {
          // Graceful procedural fallback stays active if any file fails
        }
      }),
    );
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.92, this.ctx.currentTime, 0.02);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public clearScheduled(): void {
    for (const id of this.pendingTimers) {
      window.clearTimeout(id);
    }
    this.pendingTimers = [];
  }

  private playBuffer(
    key: SampleKey,
    volume: number,
    playbackRate = 1.0,
    wet = 0.0,
    delay = 0.0,
    lowpassHz = 0,
  ): boolean {
    if (!this.ctx || !this.compressor) return false;
    const buf = this.buffers.get(key);
    if (!buf) return false;

    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = playbackRate;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.0001, volume), t);

    let lastNode: AudioNode = src;
    if (lowpassHz > 0) {
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = lowpassHz;
      lastNode.connect(lp);
      lastNode = lp;
    }

    lastNode.connect(gain).connect(this.compressor);
    if (wet > 0 && this.reverbNode) {
      const send = this.ctx.createGain();
      send.gain.value = wet;
      gain.connect(send).connect(this.reverbNode);
    }
    src.start(t);
    return true;
  }

  public playNoise(
    freq: number,
    duration: number,
    volume: number,
    wet = 0,
    filterType: BiquadFilterType = 'lowpass',
    delay = 0,
    q = 1.0,
  ): void {
    if (!this.ctx || !this.noiseBuffer || !this.compressor) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = freq * (0.94 + Math.random() * 0.12);
    filter.Q.value = q;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.0001, volume), t);
    gain.gain.exponentialRampToValueAtTime(0.0008, t + duration);

    src.connect(filter).connect(gain).connect(this.compressor);
    if (wet > 0 && this.reverbNode) {
      const wetSend = this.ctx.createGain();
      wetSend.gain.value = wet;
      gain.connect(wetSend).connect(this.reverbNode);
    }

    src.start(t, Math.random() * 0.55, duration + 0.02);
  }

  public playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    volume: number,
    type: OscillatorType = 'triangle',
    delay = 0,
  ): void {
    if (!this.ctx || !this.compressor) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), t + duration);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.0001, volume), t);
    gain.gain.exponentialRampToValueAtTime(0.0008, t + duration);

    osc.connect(gain).connect(this.compressor);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  /**
   * Layered real AKS-74U gunshot:
   * - Recorded AKS-74U bark (pitch-varied ±4% so rapid auto sounds alive)
   * - Subtle low-passed AK chamber thump underneath
   * - Heavy stamped-steel bolt carrier clack at +38ms
   * - Indoor concrete backstop slapback echo
   */
  public playGunshot(ads: boolean, isLastRound: boolean): void {
    this.unlock();
    const k = ads ? 0.94 : 1.0;
    const jitter = 0.96 + Math.random() * 0.08;

    const playedMain = this.playBuffer('fire', 0.98 * k, jitter, 0.85, 0);
    this.playBuffer('fireBody', 0.36 * k, 0.92 * jitter, 0.32, 0, 620);

    if (!playedMain) {
      this.playNoise(5400, 0.08, 0.68 * k, 0.85, 'highpass', 0, 0.8);
      this.playNoise(1050, 0.24, 0.95 * k, 0.9, 'bandpass', 0, 0.7);
    }

    // Chest-thumping sub transient + steel bolt carrier cycle at +38ms
    this.playTone(138, 36, 0.13, 0.56 * k, 'sine');
    this.playNoise(3350, 0.032, 0.26, 0.12, 'bandpass', 0.038, 3.2);

    // Distinct hollow metallic ping when firing the very last cartridge
    if (isLastRound) {
      this.playNoise(2600, 0.08, 0.32, 0.18, 'bandpass', 0.055, 4.5);
      this.playTone(1950, 1280, 0.09, 0.11, 'triangle', 0.055);
    }

    // Indoor concrete bay slapback echo
    this.playNoise(490, 0.68, 0.22, 0.95, 'lowpass', 0.068);
  }

  public playDryFire(): void {
    this.unlock();
    this.playNoise(3150, 0.026, 0.35, 0.05, 'highpass');
    this.playTone(1020, 440, 0.024, 0.14, 'square');
  }

  public playSelectorSwitch(): void {
    this.unlock();
    this.playNoise(3050, 0.032, 0.38, 0.08, 'bandpass', 0, 4.2);
    this.playTone(1580, 620, 0.028, 0.09, 'triangle');
    // Double AK receiver spring snap
    this.playNoise(1920, 0.022, 0.24, 0.05, 'bandpass', 0.032, 3.5);
  }

  public playDraw(): void {
    this.unlock();
    if (!this.playBuffer('switch', 0.68, 0.98 + Math.random() * 0.05, 0.12, 0.06)) {
      this.playNoise(2200, 0.07, 0.22, 0.05, 'bandpass', 0.08, 2.0);
    }
    this.playNoise(920, 0.18, 0.11, 0.05, 'bandpass', 0.02, 0.9);
  }

  /**
   * Frame-accurate AK-74U reload Foley synced directly to the real GLB
   * keyframe spike timestamps extracted from ak74u.glb!
   */
  public playReload(isEmpty: boolean, onBeat?: (beat: string) => void): void {
    this.unlock();
    this.clearScheduled();

    // Real recorded AKS-74U reload texture bed (subtle volume so millisecond hits lead)
    this.playBuffer('reload', 0.42, isEmpty ? 0.88 : 1.0, 0.14, isEmpty ? 0.25 : 0.6);

    const schedule = (delaySec: number, fn: () => void) => {
      const id = window.setTimeout(fn, Math.round(delaySec * 1000));
      this.pendingTimers.push(id);
    };

    if (!isEmpty) {
      // RELOAD1 (2.233s tactical reload)
      schedule(0.16, () => {
        this.playNoise(650, 0.14, 0.09, 0.04, 'bandpass', 0, 0.8); // rig tilt cloth
      });
      schedule(0.4, () => {
        this.playNoise(2950, 0.03, 0.3, 0.08, 'bandpass', 0, 4.0); // seg_046 safety flip
        onBeat?.('safety');
      });
      schedule(0.833, () => {
        this.playNoise(1920, 0.055, 0.44, 0.14, 'bandpass', 0, 3.2); // mag paddle latch
        this.playNoise(420, 0.14, 0.24, 0.1, 'bandpass', 0.02, 1.4); // hollow bakelite out
        onBeat?.('magout');
      });
      schedule(1.033, () => {
        this.playNoise(1280, 0.045, 0.22, 0.12, 'bandpass', 0, 2.2); // mag clears well
      });
      schedule(1.267, () => {
        this.playNoise(680, 0.09, 0.26, 0.08, 'bandpass', 0, 1.6); // fresh mag hook
      });
      schedule(1.467, () => {
        // Heavy rock-and-lock thwack + steel paddle snap + seg_046 return
        this.playNoise(2450, 0.05, 0.48, 0.16, 'bandpass', 0, 3.0);
        this.playTone(210, 82, 0.09, 0.26, 'sine');
        this.playNoise(3200, 0.026, 0.28, 0.08, 'highpass', 0.045);
        onBeat?.('magin');
      });
      schedule(1.8, () => {
        this.playNoise(820, 0.1, 0.1, 0.04, 'lowpass'); // shoulder settle
      });
    } else {
      // RELOAD2 (3.467s empty reload with full bolt rack)
      schedule(0.333, () => {
        this.playNoise(1950, 0.05, 0.46, 0.15, 'bandpass', 0, 3.2); // paddle slap dump
        this.playNoise(460, 0.15, 0.28, 0.12, 'bandpass', 0.02, 1.4);
        onBeat?.('magout');
      });
      schedule(0.633, () => {
        this.playNoise(2980, 0.03, 0.28, 0.08, 'bandpass', 0, 4.0); // seg_046 flip
      });
      schedule(0.967, () => {
        this.playNoise(620, 0.1, 0.25, 0.08, 'bandpass', 0, 1.6); // hook new mag
      });
      schedule(1.267, () => {
        this.playNoise(2520, 0.052, 0.5, 0.16, 'bandpass', 0, 3.0); // rock-and-lock slam
        this.playTone(195, 72, 0.1, 0.28, 'sine');
        onBeat?.('magin');
      });
      schedule(1.733, () => {
        this.playNoise(780, 0.14, 0.1, 0.04, 'bandpass', 0, 0.9); // hand reach cloth
      });
      schedule(2.267, () => {
        // recam_045 charging handle drag back (metallic slide grind)
        this.playNoise(1750, 0.16, 0.42, 0.16, 'bandpass', 0, 2.8);
        this.playNoise(3400, 0.12, 0.22, 0.12, 'highpass', 0.02);
        onBeat?.('boltback');
      });
      schedule(2.5, () => {
        // recam_045 heavy stamped-steel trunnion slam into battery + dust cover ring!
        this.playNoise(2850, 0.055, 0.56, 0.22, 'bandpass', 0, 2.8);
        this.playTone(165, 58, 0.11, 0.34, 'sine');
        this.playTone(1480, 980, 0.11, 0.12, 'triangle', 0.01);
        onBeat?.('boltrelease');
      });
      schedule(2.933, () => {
        this.playNoise(720, 0.12, 0.1, 0.05, 'lowpass');
      });
    }
  }

  public playInspect(): void {
    this.unlock();
    this.clearScheduled();
    const s = (d: number, fn: () => void) => {
      const id = window.setTimeout(fn, Math.round(d * 1000));
      this.pendingTimers.push(id);
    };
    s(0.36, () => this.playNoise(780, 0.16, 0.1, 0.04, 'bandpass', 0, 0.9));
    s(1.26, () => this.playNoise(1800, 0.06, 0.12, 0.06, 'bandpass', 0, 2.4));
    s(2.26, () => this.playNoise(1120, 0.18, 0.15, 0.06, 'bandpass', 0, 1.4));
    s(3.76, () => this.playNoise(1420, 0.14, 0.16, 0.08, 'bandpass', 0, 1.6));
  }

  public playShellBounce(bounceIndex: number): void {
    const vol = Math.max(0.03, 0.15 * Math.pow(0.62, bounceIndex));
    const rate = 1.0 + (Math.random() - 0.5) * 0.22 + bounceIndex * 0.06;
    if (!this.playBuffer('metal1', vol * 0.65, 2.35 * rate, 0.22)) {
      this.playNoise(6400 + Math.random() * 1400, 0.038, vol, 0.22, 'highpass', 0, 3.8);
    }
    this.playTone(4200 + Math.random() * 1100, 3150, 0.032, vol * 0.28, 'sine');
  }

  public playFootstep(sprinting: boolean): void {
    this.stepToggle = !this.stepToggle;
    const key: SampleKey = this.stepToggle ? 'step1' : 'step2';
    const vol = sprinting ? 0.34 : 0.19;
    if (!this.playBuffer(key, vol, sprinting ? 1.06 + Math.random() * 0.08 : 0.94 + Math.random() * 0.08, 0.14)) {
      this.playNoise(290, 0.085, vol * 0.7, 0.15, 'lowpass');
    }
  }

  public playTargetHit(isBullseye: boolean, delay: number): void {
    this.playBuffer('paper1', 0.44, 1.08 + Math.random() * 0.12, 0.16, delay);
    if (isBullseye) {
      this.playTone(1320, 1760, 0.09, 0.16, 'sine', 0.01);
      this.playTone(1760, 2240, 0.13, 0.12, 'triangle', 0.06);
    } else {
      this.playTone(880, 1180, 0.05, 0.08, 'sine', 0.01);
    }
  }

  public playImpact(surface: 'metal' | 'concrete' | 'glass', delay: number): void {
    if (surface === 'glass') {
      this.playBuffer('glass1', 0.52, 0.95 + Math.random() * 0.15, 0.24, delay);
      return;
    }
    if (surface === 'metal') {
      const hitKey: SampleKey = Math.random() < 0.5 ? 'metal1' : 'metal2';
      this.playBuffer(hitKey, 0.45, 0.94 + Math.random() * 0.16, 0.28, delay);
      if (Math.random() < 0.55) {
        const ricKey: SampleKey = (['ricochet1', 'ricochet2', 'ricochet3'] as const)[
          Math.floor(Math.random() * 3)
        ];
        this.playBuffer(ricKey, 0.34, 0.92 + Math.random() * 0.2, 0.34, delay + 0.015);
      }
      return;
    }
    const stoneKey: SampleKey = Math.random() < 0.5 ? 'stone1' : 'stone2';
    if (!this.playBuffer(stoneKey, 0.46, 0.92 + Math.random() * 0.16, 0.22, delay)) {
      this.playNoise(2050, 0.065, 0.26, 0.25, 'bandpass', delay, 1.4);
    }
    if (delay > 0.025 && Math.random() < 0.35) {
      this.playBuffer('whiz1', 0.12, 0.95 + Math.random() * 0.15, 0.1, delay * 0.45);
    }
  }

  public playRailMotor(): void {
    this.playNoise(420, 0.52, 0.15, 0.2, 'bandpass', 0, 2.2);
  }

  public dispose(): void {
    this.clearScheduled();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
