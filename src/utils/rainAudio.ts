/**
 * Lightweight Web Audio API rain sound synthesizer (zero external audio files, works 100% offline).
 */
export class RainAudioEngine {
  private ctx: AudioContext | null = null;
  private cachedBuffer: AudioBuffer | null = null;
  private gainNode: GainNode | null = null;
  private sourceNode: AudioBufferSourceNode | null = null;
  private playing = false;
  private startToken = 0;
  private startingPromise: Promise<void> | null = null;

  async start(volumePercent: number): Promise<void> {
    if (typeof window === 'undefined') return;
    // Capture token BEFORE awaiting any in-flight start so a concurrent stop() invalidates this call too
    const token = ++this.startToken;

    if (this.startingPromise) {
      await this.startingPromise;
      if (token !== this.startToken) {
        return;
      }
      if (this.playing) {
        this.setVolume(volumePercent);
        return;
      }
    }

    const startTask = (async () => {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        throw new Error('Trình duyệt không hỗ trợ Web Audio API.');
      }

      if (!this.ctx) {
        this.ctx = new AudioCtx();
        this.cachedBuffer = null;
      }
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }

      // Abort if stop() or a newer start() was called while awaiting resume()
      if (token !== this.startToken || !this.ctx) {
        return;
      }

      if (this.playing) {
        this.setVolume(volumePercent);
        return;
      }

      // Generate & cache 3-second seamless soft brown/pink noise buffer with clamped samples & loop crossfade
      if (!this.cachedBuffer) {
        const sampleRate = this.ctx.sampleRate;
        const length = sampleRate * 3;
        const buffer = this.ctx.createBuffer(1, length, sampleRate);
        const data = buffer.getChannelData(0);
        let lastOut = 0;
        for (let i = 0; i < length; i++) {
          const white = Math.random() * 2 - 1;
          lastOut = (lastOut + 0.03 * white) / 1.03;
          data[i] = Math.max(-0.95, Math.min(0.95, lastOut * 2.4));
        }
        // Crossfade 50ms at the loop boundary so seamless looping has zero click
        const fadeLen = Math.min(Math.floor(sampleRate * 0.05), Math.floor(length / 4));
        for (let i = 0; i < fadeLen; i++) {
          const t = i / fadeLen;
          const tailIdx = length - fadeLen + i;
          data[tailIdx] = data[tailIdx] * (1 - t) + data[i] * t;
        }
        this.cachedBuffer = buffer;
      }

      const source = this.ctx.createBufferSource();
      source.buffer = this.cachedBuffer;
      source.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 950;

      const gain = this.ctx.createGain();
      const targetGain = this.volumeToGain(volumePercent);
      const now = this.ctx.currentTime;
      gain.gain.setValueAtTime(0, now);
      if (targetGain > 0) {
        gain.gain.linearRampToValueAtTime(targetGain, now + 0.3);
      }

      source.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      source.start();

      this.sourceNode = source;
      this.gainNode = gain;
      this.playing = true;
    })();

    this.startingPromise = startTask;
    try {
      await startTask;
    } finally {
      if (this.startingPromise === startTask) {
        this.startingPromise = null;
      }
    }
  }

  setVolume(volumePercent: number): void {
    if (!this.ctx || !this.gainNode) return;
    const target = this.volumeToGain(volumePercent);
    const now = this.ctx.currentTime;
    this.gainNode.gain.cancelScheduledValues(now);
    if (target <= 0) {
      this.gainNode.gain.setTargetAtTime(0, now, 0.03);
    } else {
      this.gainNode.gain.setTargetAtTime(target, now, 0.08);
    }
  }

  stop(): void {
    // Invalidate any in-flight start() awaiting ctx.resume()
    this.startToken += 1;
    if (this.sourceNode) {
      try {
        this.sourceNode.stop();
        this.sourceNode.disconnect();
      } catch {
        // Ignore already stopped
      }
      this.sourceNode = null;
    }
    if (this.gainNode) {
      try {
        this.gainNode.disconnect();
      } catch {
        // Ignore
      }
      this.gainNode = null;
    }
    this.playing = false;
  }

  dispose(): void {
    this.stop();
    this.cachedBuffer = null;
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }

  isPlaying(): boolean {
    return this.playing;
  }

  private volumeToGain(volumePercent: number): number {
    const clamped = Math.max(0, Math.min(100, volumePercent));
    if (clamped === 0) return 0;
    return (clamped / 100) * 0.35;
  }
}
