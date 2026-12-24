/**
 * Lightweight Web Audio API rain sound synthesizer (zero external audio files, works 100% offline).
 */
export class RainAudioEngine {
  private ctx: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private sourceNode: AudioBufferSourceNode | null = null;
  private playing = false;
  private startingPromise: Promise<void> | null = null;

  async start(volumePercent: number): Promise<void> {
    if (typeof window === 'undefined') return;
    if (this.startingPromise) {
      await this.startingPromise;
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
      }
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }

      if (this.playing) {
        this.setVolume(volumePercent);
        return;
      }

      // Create 3-second seamless soft brown/pink noise buffer
      const sampleRate = this.ctx.sampleRate;
      const length = sampleRate * 3;
      const buffer = this.ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.03 * white) / 1.03;
        data[i] = lastOut * 2.4;
      }

      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 950;

      const gain = this.ctx.createGain();
      const targetGain = this.volumeToGain(volumePercent);
      gain.gain.setValueAtTime(0.0001, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(
        Math.max(0.0001, targetGain),
        this.ctx.currentTime + 0.35
      );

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
    this.gainNode.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
  }

  stop(): void {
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
    return (clamped / 100) * 0.35;
  }
}
