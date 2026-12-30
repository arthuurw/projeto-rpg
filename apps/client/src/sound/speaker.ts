import backgroundsUrl from '../assets/sounds/backgrounds.mp3?url';
import effectsUrl from '../assets/sounds/effects.mp3?url';
import places from '../assets/sounds/sounds.json' with { type: 'json' };
import type { Preference } from './preference.ts';
import { type Cue, nextTake, SILENCE, type Sound, type Surroundings } from './rules.ts';
import { Voices } from './voices.ts';

/** Seconds a change of volume takes, so that it does not click. */
const GLIDE = 0.03;
/** The same for the backgrounds, which follow whoever walks. */
const DRIFT = 0.6;
const BACKGROUND_VOLUME = 0.6;
/** Some browsers move the sounds of a file a little; there is silence between them to spare. */
const SLACK = 0.06;

/** Plays what it is told. Before the first click or key of the page it asks for nothing and makes no sound. */
export class Speaker {
  /** What was played since the page was opened, for tests to look at. */
  readonly info = {
    state: 'off',
    playing: 0,
    played: {} as Partial<Record<Sound, number>>,
    /** The side each sound was last played on. */
    sides: {} as Partial<Record<Sound, number>>,
    ...SILENCE,
  };
  private readonly voices = new Voices();
  /** Which recording of each effect played last. */
  private readonly last: Partial<Record<Sound, number>> = {};
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private effects: AudioBuffer | null = null;
  private loading = false;
  private readonly backgrounds = new Map<keyof Surroundings, GainNode>();
  private preference: Preference;
  private readonly over = new AbortController();

  constructor(preference: Preference) {
    this.preference = preference;
    const { signal } = this.over;
    // A finger only counts as a gesture when it leaves the screen.
    for (const gesture of ['pointerdown', 'pointerup', 'keydown'])
      window.addEventListener(gesture, () => this.wake(), { signal, capture: true });
    document.addEventListener('visibilitychange', () => this.followPage(), { signal });
  }

  set(preference: Preference): void {
    this.preference = preference;
    if (this.context) this.master?.gain.setTargetAtTime(this.loudness, this.context.currentTime, GLIDE);
  }

  play({ sound, volume, distance, rate, after = 0, pan = 0 }: Cue): void {
    const { context, master, effects } = this;
    const takes = places.effects[sound];
    const chosen = nextTake(takes.length, this.last[sound], Math.random());
    const take = takes[chosen];
    if (!context || !master || !effects || !take || context.state !== 'running' || this.loudness === 0)
      return;
    const isPlayed = this.voices.play(distance, (ended) => {
      const source = context.createBufferSource();
      const gain = context.createGain();
      source.buffer = effects;
      // Never quite the same twice.
      source.playbackRate.value = rate * (0.95 + Math.random() * 0.1);
      // A browser without sides plays everything in the middle.
      const panner = pan !== 0 && context.createStereoPanner ? context.createStereoPanner() : null;
      // The panner shares one channel between two at constant power: this keeps the middle as loud as before.
      gain.gain.value = panner ? volume * Math.SQRT2 : volume;
      if (panner) {
        panner.pan.value = pan;
        source.connect(gain).connect(panner).connect(master);
      } else source.connect(gain).connect(master);
      source.onended = () => {
        gain.disconnect();
        panner?.disconnect();
        ended();
      };
      source.start(context.currentTime + after, take.at, take.seconds + SLACK);
      return () => source.stop();
    });
    if (!isPlayed) return;
    this.last[sound] = chosen;
    this.info.played[sound] = (this.info.played[sound] ?? 0) + 1;
    this.info.sides[sound] = pan;
  }

  /** To be called every frame, with how loud each background is where the player stands. */
  surround(levels: Readonly<Surroundings>): void {
    Object.assign(this.info, levels, { playing: this.voices.count, state: this.context?.state ?? 'off' });
    if (!this.context) return;
    for (const [name, gain] of this.backgrounds)
      gain.gain.setTargetAtTime(levels[name] * BACKGROUND_VOLUME, this.context.currentTime, DRIFT);
  }

  /** For good. */
  stop(): void {
    this.over.abort();
    this.context?.close().catch(() => {});
    this.context = null;
    this.info.state = 'off';
  }

  /** What the ear takes for half as loud is much less than half. */
  private get loudness(): number {
    return this.preference.muted ? 0 : this.preference.volume ** 2;
  }

  private wake(): void {
    if (!this.context) {
      this.context = new AudioContext();
      this.master = this.context.createGain();
      this.master.gain.value = this.loudness;
      this.master.connect(this.context.destination);
    }
    this.followPage();
    if (!this.effects && !this.loading) void this.load(this.context, this.master as GainNode);
  }

  private followPage(): void {
    const { context } = this;
    if (!context) return;
    if (document.hidden) context.suspend().catch(() => {});
    else if (context.state !== 'running') context.resume().catch(() => {});
  }

  /** Without sounds the game goes on in silence, and the next click or key asks for them again. */
  private async load(context: AudioContext, master: GainNode): Promise<void> {
    this.loading = true;
    try {
      const [effects, backgrounds] = await Promise.all(
        [effectsUrl, backgroundsUrl].map(async (url) => {
          const response = await fetch(url, { signal: this.over.signal });
          if (!response.ok) throw new Error(`${url}: ${response.status}`);
          return context.decodeAudioData(await response.arrayBuffer());
        }),
      );
      if (!effects || !backgrounds || this.over.signal.aborted) return;
      this.effects = effects;
      for (const [name, { at, seconds }] of Object.entries(places.loops)) {
        const source = context.createBufferSource();
        const gain = context.createGain();
        source.buffer = backgrounds;
        source.loop = true;
        source.loopStart = at;
        source.loopEnd = at + seconds;
        gain.gain.value = 0;
        source.connect(gain).connect(master);
        source.start(0, at);
        this.backgrounds.set(name as keyof Surroundings, gain);
      }
    } catch {
      // Silence is what there was before.
    } finally {
      this.loading = false;
    }
  }
}
