export const TITLE_TRAIL_MAX_STARS = 24;
const MIN_DISTANCE_PX = 10;
const DURATION_FRAMES = 24;
const STAR_SIZES_PX = [16, 12, 20] as const;

export interface TrailStar {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly sizePx: (typeof STAR_SIZES_PX)[number];
  readonly ageFrames: number;
  readonly durationFrames: number;
}

/** The yellow stars that fall behind the pointer on the title screen. */
export class StarTrail {
  private trail: readonly TrailStar[] = [];
  private lastSpawn: { readonly x: number; readonly y: number } | null = null;

  get stars(): readonly TrailStar[] {
    return this.trail;
  }

  /** Drop a star if the pointer has moved far enough. True if it did. */
  follow(x: number, y: number): boolean {
    const last = this.lastSpawn;
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      (last !== null && Math.hypot(x - last.x, y - last.y) < MIN_DISTANCE_PX)
    ) {
      return false;
    }
    const i = this.trail.length;
    const star: TrailStar = {
      x,
      y,
      vx: ((i % 3) - 1) * 0.25,
      vy: 0.4 + (i % 2) * 0.2,
      sizePx: STAR_SIZES_PX[i % STAR_SIZES_PX.length] ?? 16,
      ageFrames: 0,
      durationFrames: DURATION_FRAMES,
    };
    this.trail = [...this.trail, star].slice(-TITLE_TRAIL_MAX_STARS);
    this.lastSpawn = { x, y };
    return true;
  }

  /** Let the stars fall for one rendered Frame. */
  step(): void {
    this.trail = this.trail
      .map((star) => ({
        ...star,
        x: star.x + star.vx,
        y: star.y + star.vy,
        ageFrames: star.ageFrames + 1,
      }))
      .filter((star) => star.ageFrames < star.durationFrames);
  }

  clear(): void {
    this.trail = [];
    this.lastSpawn = null;
  }
}
