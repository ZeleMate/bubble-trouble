/**
 * Stands in for `requestAnimationFrame`, so a frame can start as soon as the GPU has
 * finished the one before. Display refresh then neither caps nor pauses the benchmark.
 */
export interface FrameClock {
  /** Run the callbacks the page queued for the next animation frame. */
  advance(): Promise<number>;
}

type FrameTarget = Pick<
  Window,
  "requestAnimationFrame" | "cancelAnimationFrame"
>;

/** `display` waits for the real display; `uncapped` runs the queue at once. */
export function installFrameClock(
  target: FrameTarget,
  pace: "uncapped" | "display",
  now: () => number,
): FrameClock {
  if (pace === "display") {
    return {
      advance: () =>
        new Promise((resolve) => {
          target.requestAnimationFrame(resolve);
        }),
    };
  }
  let queue = new Map<number, FrameRequestCallback>();
  let lastHandle = 0;
  target.requestAnimationFrame = (callback) => {
    lastHandle += 1;
    queue.set(lastHandle, callback);
    return lastHandle;
  };
  target.cancelAnimationFrame = (handle) => {
    queue.delete(handle);
  };
  return {
    advance() {
      const due = queue;
      queue = new Map();
      const timestamp = now();
      for (const callback of due.values()) {
        callback(timestamp);
      }
      return Promise.resolve(timestamp);
    },
  };
}
