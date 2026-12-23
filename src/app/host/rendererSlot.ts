import type {
  RenderFrame,
  Renderer,
  RendererKind,
  RendererOptions,
} from "../../render/index.js";

/** The host around the slot: it owns the shell that a Renderer draws into. */
export interface RendererSlotHost {
  readonly createRenderer: (kind: RendererKind) => Promise<Renderer>;
  /** Put up the shell that belongs to this kind, before its Renderer is mounted. */
  readonly showShell: (kind: RendererKind) => void;
  readonly arenaMount: () => HTMLElement;
  /** The slot settled on this kind. */
  readonly onKindSettled: (kind: RendererKind) => void;
  /** Options and picture for a Renderer that was just mounted. */
  readonly firstFrame: () => {
    readonly options: RendererOptions;
    readonly frame: RenderFrame;
  };
}

/**
 * Holds the one Renderer on screen and swaps it for another. Renderers load and mount
 * asynchronously, so a newer choice can overtake an older one: the last choice wins, whatever
 * finishes late is disposed, and a Renderer that fails to mount falls back to Retro.
 */
export class RendererSlot {
  private active: Renderer | null;
  /** Being mounted. Kept here so that a newer choice can stop it. */
  private mounting: Renderer | null = null;
  private currentKind: RendererKind;
  private targetKind: RendererKind;
  private started = false;
  /** Goes up with every choice, so that an older one can tell it was overtaken. */
  private swap = 0;

  constructor(
    initialKind: RendererKind,
    initialRenderer: Renderer | null,
    private readonly host: RendererSlotHost,
  ) {
    this.active = initialRenderer;
    this.currentKind = initialKind;
    this.targetKind = initialKind;
  }

  get kind(): RendererKind {
    return this.currentKind;
  }

  render(frame: RenderFrame): void {
    this.active?.render(frame);
  }

  setOptions(options: RendererOptions): void {
    this.active?.setOptions(options);
  }

  /** Mount the first Renderer: the injected one, or a new one of the initial kind. */
  async start(): Promise<void> {
    this.started = true;
    const initialRenderer = this.active;
    this.active = null;
    await this.mountWithFallback(
      this.currentKind,
      this.beginSwap(),
      initialRenderer,
    );
  }

  /** Show another kind. Before start() this only decides what start() will mount. */
  async select(kind: RendererKind): Promise<void> {
    const settledOrUnderway = this.active !== null || this.mounting !== null;
    if (this.started && settledOrUnderway && kind === this.targetKind) {
      return;
    }
    this.targetKind = kind;
    const swap = this.beginSwap();

    if (!this.started) {
      this.disposeActive();
      this.settle(kind);
    } else if (kind === this.currentKind && this.active !== null) {
      this.settle(kind);
    } else {
      await this.mountWithFallback(kind, swap, null);
    }
  }

  dispose(): void {
    this.beginSwap();
    this.disposeActive();
  }

  /** Overtake every swap that is still underway. */
  private beginSwap(): number {
    this.swap += 1;
    const overtaken = this.mounting;
    this.mounting = null;
    overtaken?.dispose();
    return this.swap;
  }

  private disposeActive(): void {
    this.active?.dispose();
    this.active = null;
  }

  private settle(kind: RendererKind): void {
    this.currentKind = kind;
    this.targetKind = kind;
    this.host.showShell(kind);
    this.host.onKindSettled(kind);
  }

  private async mountWithFallback(
    kind: RendererKind,
    swap: number,
    prebuilt: Renderer | null,
  ): Promise<void> {
    try {
      await this.mount(kind, swap, prebuilt);
      return;
    } catch {
      if (swap !== this.swap) {
        return;
      }
    }
    // The old Renderer is still there if the new one could not even be created.
    if (this.active === null) {
      try {
        await this.mount("retro", swap, null);
        return;
      } catch {
        if (swap !== this.swap) {
          return;
        }
        this.currentKind = "retro";
      }
    }
    this.settle(this.currentKind);
  }

  /** Create, mount and show a Renderer, unless a newer choice overtakes it. */
  private async mount(
    kind: RendererKind,
    swap: number,
    prebuilt: Renderer | null,
  ): Promise<void> {
    const renderer = prebuilt ?? (await this.host.createRenderer(kind));
    if (swap !== this.swap) {
      renderer.dispose();
      return;
    }
    this.disposeActive();
    this.host.showShell(kind);
    this.mounting = renderer;
    try {
      await renderer.mount(this.host.arenaMount());
    } catch (error) {
      renderer.dispose();
      throw error;
    } finally {
      if (this.mounting === renderer) {
        this.mounting = null;
      }
    }
    if (swap !== this.swap) {
      renderer.dispose();
      return;
    }
    this.active = renderer;
    this.currentKind = kind;
    this.targetKind = kind;
    this.host.onKindSettled(kind);
    const { options, frame } = this.host.firstFrame();
    renderer.setOptions(options);
    renderer.render(frame);
  }
}
