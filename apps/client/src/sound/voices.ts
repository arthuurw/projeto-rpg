export const MAX_VOICES = 16;

interface Voice {
  volume: number;
  stop: () => void;
}

/** Who gets to be heard when there is more to hear than voices: the loudest, which are the closest. */
export class Voices {
  private readonly playing = new Set<Voice>();

  get count(): number {
    return this.playing.size;
  }

  /**
   * Starts a sound if there is a voice for it, taking it from the weakest one when all are in use. `start` gets
   * what to call when the sound ends, and returns how to cut it short.
   */
  play(volume: number, start: (ended: () => void) => () => void): boolean {
    if (this.playing.size >= MAX_VOICES) {
      let weakest: Voice | null = null;
      for (const voice of this.playing) if (!weakest || voice.volume < weakest.volume) weakest = voice;
      if (!weakest || weakest.volume >= volume) return false;
      this.playing.delete(weakest);
      weakest.stop();
    }
    const voice: Voice = { volume, stop: () => {} };
    this.playing.add(voice);
    voice.stop = start(() => this.playing.delete(voice));
    return true;
  }
}
