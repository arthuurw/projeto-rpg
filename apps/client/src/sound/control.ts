import { worldMap } from '@rpg/content';
import type { TextKey } from '../i18n.ts';
import type { WorldState } from '../world-state.ts';
import { keepPreference, readPreference } from './preference.ts';
import { Backgrounds, Ears, SILENCE } from './rules.ts';
import { Speaker } from './speaker.ts';

const store = () => localStorage;

/** Everything there is to hear, and the button and the slider that rule it. */
export class SoundControl {
  private readonly preference = readPreference(store);
  private readonly speaker = new Speaker(this.preference);
  private readonly ears = new Ears(worldMap);
  private readonly backgrounds = new Backgrounds(worldMap);
  private readonly state: WorldState;
  private readonly yaw: () => number;
  private last = performance.now();

  /** `yaw` says how the camera is turned, which is what left and right follow. */
  constructor(state: WorldState, yaw: () => number, text: (key: TextKey) => string, leaving: AbortSignal) {
    this.state = state;
    this.yaw = yaw;
    const mute = document.getElementById('mute') as HTMLButtonElement;
    const volume = document.getElementById('volume') as HTMLInputElement;
    mute.ariaLabel = text('sound.mute');
    mute.title = text('sound.mute');
    volume.ariaLabel = text('sound.volume');
    volume.title = text('sound.volume');
    const show = () => {
      mute.ariaPressed = String(this.preference.muted);
      volume.value = String(Math.round(this.preference.volume * 100));
    };
    const change = (what: Partial<typeof this.preference>) => {
      Object.assign(this.preference, what);
      show();
      this.speaker.set(this.preference);
      keepPreference(store, this.preference);
    };
    show();
    mute.addEventListener('click', () => change({ muted: !this.preference.muted }));
    // Whoever moves it wants to hear it.
    volume.addEventListener('input', () => change({ volume: Number(volume.value) / 100, muted: false }));
    // Or the arrows would go on changing the volume instead of turning the camera.
    volume.addEventListener('pointerup', () => volume.blur());
    document.addEventListener(
      'click',
      ({ target }) => {
        if (target instanceof Element && target.closest('button'))
          this.speaker.play({ sound: 'click', volume: 0.35, distance: 0, rate: 1 });
      },
      { signal: leaving },
    );
    document.addEventListener('visibilitychange', () => this.ears.resume(state), { signal: leaving });
    leaving.addEventListener('abort', () => this.stop());
  }

  get info(): Speaker['info'] {
    return this.speaker.info;
  }

  /** For good: this page is no longer in the world. */
  stop(): void {
    this.speaker.stop();
  }

  /** To be called every frame. */
  refresh(): void {
    const now = performance.now();
    const cues = this.ears.listen(this.state, (now - this.last) / 1000, this.yaw());
    this.last = now;
    // The closest first: they are the ones to be heard if there are not enough voices.
    for (const cue of cues.sort((a, b) => a.distance - b.distance)) this.speaker.play(cue);
    const { self } = this.state;
    this.speaker.surround(self ? this.backgrounds.at(self.motion.x, self.motion.y) : SILENCE);
  }
}
