import { afterEach, describe, expect, it, vi } from "vitest";
import { HAPTIC_PATTERNS, haptic } from "@/lib/haptics";
import { DURATION, isSkipKey, staggerDelay } from "@/lib/motion";

describe("staggerDelay", () => {
  it("steps 40 ms per item by default", () => {
    expect(staggerDelay(0)).toBe(0);
    expect(staggerDelay(3)).toBeCloseTo(0.12);
  });

  it("caps the total at 400 ms", () => {
    expect(staggerDelay(50)).toBe(0.4);
  });

  it("takes its own step and cap, and never goes negative", () => {
    expect(staggerDelay(2, { step: 0.03 })).toBeCloseTo(0.06);
    expect(staggerDelay(10, { step: 0.05, cap: 0.2 })).toBe(0.2);
    expect(staggerDelay(-1)).toBe(0);
  });
});

describe("motion tokens", () => {
  it("keeps UI motion at 300 ms or less and hero beats in the story range", () => {
    expect(DURATION.instant).toBe(0.1);
    expect(DURATION.quick).toBe(0.2);
    expect(DURATION.move).toBe(0.3);
    expect(DURATION.story).toBe(0.6);
    expect(DURATION.storyLong).toBe(1.2);
  });
});

describe("isSkipKey", () => {
  it("skips on Enter and Space only", () => {
    expect(isSkipKey("Enter")).toBe(true);
    expect(isSkipKey(" ")).toBe(true);
    expect(isSkipKey("Escape")).toBe(false);
    expect(isSkipKey("a")).toBe(false);
  });
});

describe("haptic", () => {
  afterEach(() => vi.unstubAllGlobals());

  function stub({ vibrate, reduced = false }: { vibrate?: unknown; reduced?: boolean }) {
    vi.stubGlobal("navigator", vibrate === undefined ? {} : { vibrate });
    vi.stubGlobal("window", { matchMedia: () => ({ matches: reduced }) });
  }

  it("does nothing on the server", () => {
    expect(() => haptic("tap")).not.toThrow();
  });

  it("vibrates with the pattern for each kind", () => {
    const vibrate = vi.fn(() => true);
    stub({ vibrate });
    haptic("tick");
    haptic("warning");
    expect(vibrate).toHaveBeenNthCalledWith(1, 8);
    expect(vibrate).toHaveBeenNthCalledWith(2, [30, 60, 30]);
    expect(HAPTIC_PATTERNS.tap).toBe(12);
    expect(HAPTIC_PATTERNS.success).toEqual([12, 40, 12]);
  });

  it("does nothing without the Vibration API (iOS Safari, most desktops)", () => {
    stub({});
    expect(() => haptic("warning")).not.toThrow();
  });

  it("does nothing when reduced motion is on", () => {
    const vibrate = vi.fn(() => true);
    stub({ vibrate, reduced: true });
    haptic("warning");
    expect(vibrate).not.toHaveBeenCalled();
  });

  it("swallows a browser that throws", () => {
    stub({
      vibrate: () => {
        throw new Error("blocked");
      },
    });
    expect(() => haptic("tap")).not.toThrow();
  });
});
