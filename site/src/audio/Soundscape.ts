import type { FocusState } from "../app/story";

/** Synthetic preview tracks. Replace source creation here with recorded AudioBuffers. */
export class Soundscape {
  private context?: AudioContext;
  private master?: GainNode;
  private tracks: GainNode[] = [];
  private tail?: GainNode;
  muted = false;
  async start(): Promise<void> {
    if (!this.context) {
      this.context = new AudioContext();
      this.master = this.context.createGain();
      this.master.gain.value = 0;
      this.master.connect(this.context.destination);
      const delay = this.context.createDelay(1);
      delay.delayTime.value = 0.24;
      const feedback = this.context.createGain();
      feedback.gain.value = 0.35;
      this.tail = this.context.createGain();
      this.tail.gain.value = 0;
      this.master.connect(delay);
      delay.connect(feedback).connect(delay);
      delay.connect(this.tail).connect(this.context.destination);
      for (const frequency of [110, 220, 330]) {
        const oscillator = this.context.createOscillator();
        const gain = this.context.createGain();
        oscillator.frequency.value = frequency;
        gain.gain.value = 0;
        oscillator.connect(gain).connect(this.master);
        oscillator.start();
        this.tracks.push(gain);
      }
    }
    await this.context.resume();
  }
  update(focus: FocusState, active: boolean): void {
    if (!this.context || !this.master) return;
    const now = this.context.currentTime;
    if (active || this.muted) this.tail?.gain.setTargetAtTime(0, now, 0.15);
    this.master.gain.setTargetAtTime(
      active && !this.muted ? 0.08 : 0,
      now,
      0.3,
    );
    this.tracks.forEach((gain, index) => {
      const selected =
        (index === 1 && focus.id === "stall") ||
        (index === 2 && focus.id === "street");
      gain.gain.setTargetAtTime(
        index === 0 ? 0.12 : selected ? focus.strength * 0.35 : 0,
        now,
        0.25,
      );
    });
  }
  end(): void {
    if (!this.context || !this.tail || this.muted) return;
    const now = this.context.currentTime;
    this.tail.gain.cancelScheduledValues(now);
    this.tail.gain.setValueAtTime(0.5, now);
    this.tail.gain.setTargetAtTime(0, now + 0.1, 0.45);
  }
  pause(): void {
    void this.context?.suspend();
  }
  resume(): void {
    void this.context?.resume();
  }
  dispose(): void {
    void this.context?.close();
  }
}
