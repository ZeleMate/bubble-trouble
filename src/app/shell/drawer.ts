import type { ControlKit } from "./controlKit.js";

export interface DrawerOptions {
  readonly name: "settings" | "replay" | "agent";
  readonly ariaLabel: string;
  /** Heading that only Modern shows. */
  readonly modernTitle?: string;
  readonly toggleLabel: string;
  /** Extra class of the Retro toggle button. */
  readonly retroToggleClass?: string;
  readonly modernPanelClass?: string;
  /** Called whenever the drawer opens or closes. */
  readonly onOpenChange?: (open: boolean) => void;
  /** Called when the player clicks the toggle button. */
  readonly onToggle?: (open: boolean) => void;
}

/** A panel at the side of the shell and the button in the toolbar that opens it. */
export class Drawer {
  readonly panel: HTMLElement;
  readonly toggle: HTMLButtonElement;
  private readonly hiddenClass: string;
  private readonly onOpenChange: DrawerOptions["onOpenChange"];
  private isOpen = false;

  constructor(kit: ControlKit, options: DrawerOptions) {
    const { name, modernTitle, modernPanelClass } = options;
    this.onOpenChange = options.onOpenChange;
    this.hiddenClass = kit.pick(
      `mac-${name}-drawer--hidden`,
      "modern-drawer--hidden",
    );
    const look = kit.pick(
      `mac-${name}-drawer`,
      modernPanelClass === undefined
        ? "modern-glass modern-drawer"
        : `modern-glass modern-drawer ${modernPanelClass}`,
    );
    this.panel = kit.tagged(
      "section",
      `${name}-drawer`,
      `${look} ${this.hiddenClass}`,
    );
    this.panel.setAttribute("aria-label", options.ariaLabel);
    if (modernTitle !== undefined && kit.prefix === "modern") {
      this.panel.append(kit.el("h2", "modern-drawer-title", modernTitle));
    }

    this.toggle = kit.button(
      options.toggleLabel,
      `btn-${name}`,
      () => {
        this.setOpen(!this.isOpen);
        options.onToggle?.(this.isOpen);
      },
      kit.pick(options.retroToggleClass ?? "", "modern-util-btn"),
    );
    this.toggle.setAttribute("aria-expanded", "false");
  }

  get open(): boolean {
    return this.isOpen;
  }

  setOpen(open: boolean): void {
    this.isOpen = open;
    this.panel.classList.toggle(this.hiddenClass, !open);
    this.toggle.setAttribute("aria-expanded", open ? "true" : "false");
    this.onOpenChange?.(open);
  }
}
