import { describe, expect, it } from "vitest";

import {
  StarTrail,
  TITLE_TRAIL_MAX_STARS,
} from "../../src/app/title/starTrail.js";
import { nextTitleFocusIndex } from "../../src/app/title/titleMenu.js";
import {
  TITLE_EMBLEM_HEIGHT,
  TITLE_EMBLEM_WIDTH,
  TITLE_FOAM_BUBBLE_COUNT,
  getTitleFoamClusterSpec,
  getTitleStarBuffer,
  renderTitleBackdropBuffer,
  renderTitleEmblemBuffer,
} from "../../src/render/retro/titleScreenArt.js";

describe("1996 Title Screen 3D artwork and star cursor trail", () => {
  it("renders and caches the 640x480 Act 1 limestone and seashell backdrop with radial and menu vignette", () => {
    const buf = renderTitleBackdropBuffer(640, 480);
    expect(buf.width).toBe(640);
    expect(buf.height).toBe(480);
    expect(renderTitleBackdropBuffer(640, 480)).toBe(buf);

    // Center focus region is brighter than darkened bottom menu region and far corner
    const lumaAt = (x: number, y: number): number => {
      const idx = (y * buf.width + x) * 4;
      return (
        (buf.data[idx] ?? 0) +
        (buf.data[idx + 1] ?? 0) +
        (buf.data[idx + 2] ?? 0)
      );
    };
    const centerLuma = lumaAt(320, 150);
    const cornerLuma = lumaAt(8, 8);
    const bottomLuma = lumaAt(320, 450);
    expect(centerLuma).toBeGreaterThan(cornerLuma);
    expect(centerLuma).toBeGreaterThan(bottomLuma);
  });

  it("generates 50+ small glossy dark-purple micro-bubbles hugging the emblem silhouette", () => {
    const spec = getTitleFoamClusterSpec();
    expect(TITLE_FOAM_BUBBLE_COUNT).toBeGreaterThanOrEqual(50);
    expect(spec.length).toBeGreaterThanOrEqual(50);
    for (const bubble of spec) {
      expect(bubble.radius).toBeGreaterThanOrEqual(5);
      expect(bubble.radius).toBeLessThanOrEqual(14);
      expect(bubble.cx).toBeGreaterThan(0);
      expect(bubble.cx).toBeLessThan(TITLE_EMBLEM_WIDTH);
      expect(bubble.cy).toBeGreaterThan(0);
      expect(bubble.cy).toBeLessThan(TITLE_EMBLEM_HEIGHT);
    }
  });

  it("bakes and caches the 580x215 3D marbled orange-gold TIDE POPPERS emblem over purple foam", () => {
    const emblem = renderTitleEmblemBuffer();
    expect(emblem.width).toBe(TITLE_EMBLEM_WIDTH);
    expect(emblem.height).toBe(TITLE_EMBLEM_HEIGHT);
    expect(renderTitleEmblemBuffer()).toBe(emblem);

    let orangeGoldPixels = 0;
    let purpleFoamPixels = 0;
    for (let i = 0; i < emblem.data.length; i += 4) {
      const r = emblem.data[i] ?? 0;
      const g = emblem.data[i + 1] ?? 0;
      const b = emblem.data[i + 2] ?? 0;
      const a = emblem.data[i + 3] ?? 0;
      if (a < 180) {
        continue;
      }
      if (r > 180 && g > 70 && b < 130) {
        orangeGoldPixels += 1;
      } else if (b > g + 15 && b > 55) {
        purpleFoamPixels += 1;
      }
    }
    expect(orangeGoldPixels).toBeGreaterThan(2500);
    expect(purpleFoamPixels).toBeGreaterThan(1500);

    const star16 = getTitleStarBuffer(16);
    expect(star16.width).toBe(16);
    expect(star16.height).toBe(16);
    expect(getTitleStarBuffer(16)).toBe(star16);
    expect(getTitleStarBuffer(12).width).toBe(12);
    expect(getTitleStarBuffer(20).width).toBe(20);
  });

  it("navigates the 2-column Title menu and steps the star cursor trail cleanly", () => {
    expect(nextTitleFocusIndex(0, "ArrowDown")).toBe(1);
    expect(nextTitleFocusIndex(2, "ArrowDown")).toBe(6);
    expect(nextTitleFocusIndex(5, "ArrowDown")).toBe(6);
    expect(nextTitleFocusIndex(6, "ArrowDown")).toBe(0);
    expect(nextTitleFocusIndex(0, "ArrowUp")).toBe(6);
    expect(nextTitleFocusIndex(6, "ArrowUp")).toBe(2);
    expect(nextTitleFocusIndex(6, "ArrowLeft")).toBe(2);
    expect(nextTitleFocusIndex(6, "ArrowRight")).toBe(5);
    expect(nextTitleFocusIndex(1, "ArrowRight")).toBe(4);
    expect(nextTitleFocusIndex(4, "ArrowLeft")).toBe(1);
    expect(nextTitleFocusIndex(3, "Home")).toBe(0);
    expect(nextTitleFocusIndex(1, "End")).toBe(6);
    expect(nextTitleFocusIndex(0, "Space")).toBeNull();

    // Pointer movement spawns stars every >= 10 px, capped at TITLE_TRAIL_MAX_STARS
    const trail = new StarTrail();
    expect(trail.follow(100, 100)).toBe(true);
    expect(trail.follow(103, 104)).toBe(false);
    expect(trail.follow(Number.NaN, 300)).toBe(false);
    expect(trail.stars).toHaveLength(1);
    for (let i = 1; i <= TITLE_TRAIL_MAX_STARS + 5; i += 1) {
      expect(trail.follow(100 + i * 16, 100)).toBe(true);
    }
    expect(trail.stars).toHaveLength(TITLE_TRAIL_MAX_STARS);

    trail.step();
    expect(trail.stars).toHaveLength(TITLE_TRAIL_MAX_STARS);
    expect(trail.stars[0]?.ageFrames).toBe(1);
    for (let i = 0; i < 30; i += 1) {
      trail.step();
    }
    expect(trail.stars).toEqual([]);

    // After a clear the next star may start anywhere
    trail.follow(700, 100);
    trail.clear();
    expect(trail.stars).toEqual([]);
    expect(trail.follow(700, 100)).toBe(true);
  });
});
