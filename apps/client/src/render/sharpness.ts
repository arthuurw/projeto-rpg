/** Frames per second below which the picture gives up detail to move better. */
const SLOW_FPS = 24;
const WINDOW_MS = 2000;
/** One slow window may be the page loading, or the computer busy with something else. */
const SLOW_WINDOWS = 2;
const STEP = 0.75;
const LEAST = 0.4;

/**
 * Decides how many pixels to draw, as a share of what the screen has. It only goes down: going back up
 * would bring back the slowness it was meant to cure, and the picture would keep changing.
 */
export class Sharpness {
  share = 1;
  private frames = 0;
  private slowWindows = 0;
  private since: number | null = null;
  private last = 0;

  /** To be called on every frame; returns whether `share` changed. */
  frame(now: number): boolean {
    // A hidden page draws nothing for a while, which says nothing about its speed.
    const paused = this.since === null || now - this.last > WINDOW_MS;
    this.last = now;
    if (paused || this.since === null) {
      this.since = now;
      this.frames = 0;
      return false;
    }
    this.frames += 1;
    const elapsed = now - this.since;
    if (elapsed < WINDOW_MS) return false;
    const fps = (this.frames * 1000) / elapsed;
    this.since = now;
    this.frames = 0;
    this.slowWindows = fps < SLOW_FPS ? this.slowWindows + 1 : 0;
    if (this.slowWindows < SLOW_WINDOWS || this.share === LEAST) return false;
    this.slowWindows = 0;
    this.share = Math.max(LEAST, this.share * STEP);
    return true;
  }
}
