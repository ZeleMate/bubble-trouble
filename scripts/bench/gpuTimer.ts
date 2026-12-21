/**
 * Times every WebGPU pass on the page from the outside, so the benchmark needs no
 * hooks in the renderer.
 */
import type { PassInterval } from "./frameStats.js";

const MAX_PASSES = 256;

// WebGPU globals that TypeScript's DOM library does not declare.
declare const GPUBufferUsage: Readonly<
  Record<"MAP_READ" | "COPY_SRC" | "COPY_DST" | "QUERY_RESOLVE", number>
>;
declare const GPUMapMode: Readonly<Record<"READ", number>>;

interface OpenFrame {
  readonly device: GPUDevice;
  readonly querySet: GPUQuerySet;
  passCount: number;
}

export interface GpuTimer {
  /** Passes encoded from here on belong to a new frame. */
  beginFrame(): void;
  /** Resolves once the GPU has finished the frame. `null` when nothing was timed. */
  endFrame(): Promise<readonly PassInterval[] | null>;
}

/** Install before the renderer starts. Without timestamp support it yields `null`. */
export function installGpuTimer(): GpuTimer {
  let recording = false;
  let frame: OpenFrame | null = null;
  const freeSets = new WeakMap<GPUDevice, GPUQuerySet[]>();
  const deviceOf = new WeakMap<GPUCommandEncoder, GPUDevice>();

  const claimQueries = (
    encoder: GPUCommandEncoder,
  ): { timestampWrites?: GPURenderPassTimestampWrites } => {
    const device = deviceOf.get(encoder);
    if (!recording || device?.features.has("timestamp-query") !== true) {
      return {};
    }
    frame ??= {
      device,
      querySet:
        freeSets.get(device)?.pop() ??
        device.createQuerySet({ type: "timestamp", count: MAX_PASSES * 2 }),
      passCount: 0,
    };
    if (frame.device !== device || frame.passCount >= MAX_PASSES) {
      throw new Error("A frame used two devices or too many passes to time.");
    }
    const index = frame.passCount * 2;
    frame.passCount += 1;
    return {
      timestampWrites: {
        querySet: frame.querySet,
        beginningOfPassWriteIndex: index,
        endOfPassWriteIndex: index + 1,
      },
    };
  };

  if (typeof GPUDevice !== "undefined") {
    // Each original is called with its own receiver below.
    /* eslint-disable @typescript-eslint/unbound-method */
    const { createCommandEncoder } = GPUDevice.prototype;
    const { beginRenderPass, beginComputePass } = GPUCommandEncoder.prototype;
    /* eslint-enable @typescript-eslint/unbound-method */
    GPUDevice.prototype.createCommandEncoder = function (descriptor) {
      const encoder = createCommandEncoder.call(this, descriptor);
      deviceOf.set(encoder, this);
      return encoder;
    };
    GPUCommandEncoder.prototype.beginRenderPass = function (descriptor) {
      return beginRenderPass.call(this, {
        ...descriptor,
        ...claimQueries(this),
      });
    };
    GPUCommandEncoder.prototype.beginComputePass = function (descriptor) {
      return beginComputePass.call(this, {
        ...descriptor,
        ...claimQueries(this),
      });
    };
  }

  return {
    beginFrame() {
      recording = true;
      frame = null;
    },
    async endFrame() {
      recording = false;
      const ended = frame;
      frame = null;
      if (ended === null) {
        return null;
      }
      const { device, querySet, passCount } = ended;
      const size = passCount * 2 * BigUint64Array.BYTES_PER_ELEMENT;
      const resolved = device.createBuffer({
        size,
        usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
      });
      const readable = device.createBuffer({
        size,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      const encoder = device.createCommandEncoder();
      encoder.resolveQuerySet(querySet, 0, passCount * 2, resolved, 0);
      encoder.copyBufferToBuffer(resolved, 0, readable, 0, size);
      device.queue.submit([encoder.finish()]);
      await readable.mapAsync(GPUMapMode.READ);
      const times = new BigUint64Array(readable.getMappedRange().slice(0));
      resolved.destroy();
      readable.destroy();
      freeSets.set(device, [...(freeSets.get(device) ?? []), querySet]);
      return Array.from({ length: passCount }, (_, index) => ({
        startNs: times[index * 2] ?? 0n,
        endNs: times[index * 2 + 1] ?? 0n,
      }));
    },
  };
}
