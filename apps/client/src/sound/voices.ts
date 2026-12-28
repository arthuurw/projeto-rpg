export const MAX_VOICES = 16;

interface Voice {
  distance: number;
  stop: () => void;
}

/** Who gets to be heard when there is more to hear than voices: whoever is closest. */
export class Voices {
  private readonly playing = new Set<Voice>();

  get count(): number {
    return this.playing.size;
  }

  /**
   * Starts a sound if there is a voice for it, taking it from the farthest one when all are in use. `start` gets
   * what to call when the sound ends, and returns how to cut it short.
   */
  play(distance: number, start: (ended: () => void) => () => void): boolean {
    if (this.playing.size >= MAX_VOICES) {
      let farthest: Voice | null = null;
      for (const voice of this.playing) if (!farthest || voice.distance > farthest.distance) farthest = voice;
      if (!farthest || farthest.distance <= distance) return false;
      this.playing.delete(farthest);
      farthest.stop();
    }
    const voice: Voice = { distance, stop: () => {} };
    this.playing.add(voice);
    voice.stop = start(() => this.playing.delete(voice));
    return true;
  }
}
