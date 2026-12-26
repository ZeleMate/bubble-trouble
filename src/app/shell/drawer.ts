import type { ControlKit } from "./controlKit.js";
import { setHidden } from "../dom.js";

export interface DrawerOptions {
  readonly name: "settings" | "replay" | "agent";
  readonly ariaLabel: string;
  /** Heading at the top of the panel. */
  readonly title: string;
  /** Called whenever the drawer opens or closes. */
  readonly onOpenChange?: (open: boolean) => void;
}

/** A panel at the side of the shell. The menus open it, and it has its own way to close. */
export class Drawer {
  readonly panel: HTMLElement;
  private readonly onOpenChange: DrawerOptions["onOpenChange"];

  constructor(kit: ControlKit, options: DrawerOptions) {
    const { name, title, ariaLabel } = options;
    this.onOpenChange = options.onOpenChange;
    this.panel = kit.tagged(
      "section",
      `${name}-drawer`,
      `drawer drawer--${name}`,
    );
    this.panel.setAttribute("aria-label", ariaLabel);
    this.panel.tabIndex = -1;
    this.panel.hidden = true;
    const head = kit.el("header", "drawer-head");
    head.append(
      kit.el("h2", "drawer-title", title),
      kit.button("Close", `${name}-close`, () => {
        this.setOpen(false);
      }),
    );
    this.panel.append(head);
  }

  get open(): boolean {
    return !this.panel.hidden;
  }

  setOpen(open: boolean): void {
    setHidden(this.panel, !open);
    this.onOpenChange?.(open);
  }

  /** Bring the keyboard here, so that Tab goes on with the controls of the drawer. */
  focus(): void {
    this.panel.focus();
  }
}
