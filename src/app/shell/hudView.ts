import { PEARL_LETTERS, type PearlLetter } from "../../sim/index.js";
import type { HudSnapshot } from "../hudState.js";
import { MEDAL_KINDS, type MedalView } from "../medals.js";
import type { GameShellCallbacks } from "./contract.js";
import type { ControlKit, IconButton } from "./controlKit.js";
import { createLineIcon } from "./icons.js";
import {
  setAttr,
  setBarPercent,
  setClassName,
  setFlag,
  setHidden,
  setText,
} from "../dom.js";

const BOSS_PIPS = 3;
const SCORE_DIGITS = 6;
const MEDAL_STATUS_TEXT: Readonly<Record<MedalView["status"], string>> = {
  missing: "not won yet",
  won: "won",
  new: "new",
};

interface MedalChip {
  readonly root: HTMLElement;
  readonly label: HTMLElement;
  readonly status: HTMLElement;
}

/**
 * The live readouts of a Run, the banner over the Arena and the two buttons of the game.
 * A layout decides where each part goes.
 */
export class HudView {
  /** Lives, score and bonus. */
  readonly tally: HTMLElement;
  readonly pearls: HTMLElement;
  /** What the Level is played against: the clock, the pushes that are left, or the Kraken. */
  readonly stakes: HTMLElement;
  /** Where the Run stands, for the menu. */
  readonly runInfo: HTMLElement;
  readonly banner: HTMLElement;
  /** Pause and Menu. */
  readonly buttons: HTMLElement;
  private readonly score: HTMLElement;
  /** The empty places of the score, as on an arcade machine. */
  private readonly scoreZeros: HTMLElement;
  private readonly highScore: HTMLElement;
  private readonly lives: HTMLElement;
  private readonly bonus: HTMLElement;
  private readonly act: HTMLElement;
  private readonly level: HTMLElement;
  private readonly levelName: HTMLElement;
  private readonly pearlLetters = new Map<PearlLetter, HTMLElement>();
  private readonly clock: HTMLElement;
  private readonly time: HTMLElement;
  private readonly timeFill: HTMLElement;
  private readonly boss: HTMLElement;
  private readonly bossHp: HTMLElement;
  private readonly bossPips: readonly HTMLElement[];
  private readonly pushes: HTMLElement;
  private readonly pushPips: HTMLElement;
  private readonly bannerTitle: HTMLElement;
  private readonly bannerSubtitle: HTMLElement;
  private readonly bannerMedals: HTMLElement;
  private readonly medalChips: readonly MedalChip[];
  private readonly bannerAction: HTMLButtonElement;
  private readonly bannerLevels: HTMLButtonElement;
  private readonly bannerMenu: HTMLButtonElement;
  private readonly pauseButton: IconButton;
  private readonly menuButton: IconButton;

  constructor(
    private readonly kit: ControlKit,
    callbacks: GameShellCallbacks,
  ) {
    this.score = kit.tagged("span", "hud-score", "hud-value", "0");
    this.lives = kit.tagged("span", "hud-lives", "hud-value", "3");
    this.scoreZeros = kit.el("span", "score-zeros");
    this.bonus = kit.tagged("span", "hud-multiplier", "hud-bonus", "×1");
    const lives = kit.el("span", "hud-lives");
    lives.append(
      // Pip as in the picture, or a fine drawing of a fish.
      kit.kind === "retro"
        ? kit.el("span", "life-sprite")
        : createLineIcon(kit.doc, "fish"),
      kit.el("span", "sr-only", "Lives"),
      this.lives,
    );
    const score = kit.el("span", "hud-score");
    score.append(kit.el("span", "sr-only", "Score"));
    if (kit.kind === "retro") {
      this.scoreZeros.setAttribute("aria-hidden", "true");
      score.append(this.scoreZeros);
    }
    score.append(this.score, this.bonus);
    this.tally = kit.el("div", "hud-tally");
    this.tally.append(lives, score);

    this.pearls = kit.tagged("div", "hud-pearl", "hud-pearl");
    for (const letter of PEARL_LETTERS) {
      const el = kit.el("span", "pearl-letter", letter);
      el.setAttribute("data-letter", letter);
      this.pearlLetters.set(letter, el);
      this.pearls.append(el);
    }

    this.time = kit.tagged("span", "hud-time", "hud-value", "60");
    this.timeFill = kit.tagged("span", "hud-time-bar", "clock-fill");
    const line = kit.el("span", "clock-line");
    line.append(this.timeFill);
    this.clock = kit.el("div", "clock");
    this.clock.append(kit.el("span", "sr-only", "Seconds"), this.time, line);

    this.bossHp = kit.tagged("span", "hud-boss-hp", "sr-only", "3/3");
    this.bossPips = Array.from({ length: BOSS_PIPS }, () =>
      kit.el("span", "pip boss-pip boss-pip--intact"),
    );
    this.boss = this.pipRow("hud-boss-panel", "Kraken", ...this.bossPips);
    this.boss.append(this.bossHp);

    this.pushPips = kit.el("span", "pips");
    this.pushes = this.pipRow("hud-pushes", "Pushes");
    this.pushes.setAttribute("role", "img");
    this.pushes.append(this.pushPips);
    this.stakes = kit.el("div", "hud-stakes");
    this.stakes.append(this.boss, this.pushes, this.clock);

    this.levelName = kit.tagged("h2", "hud-level-name", "run-info-name");
    this.act = kit.tagged("span", "hud-act", "", "ACT 1");
    this.level = kit.tagged("span", "hud-level", "", "LV 1/3");
    this.highScore = kit.tagged("span", "hud-high-score", "", "0");
    const best = kit.el("span", "", "BEST ");
    best.append(this.highScore);
    const facts = kit.el("p", "run-info-facts");
    facts.append(this.act, this.level, best);
    this.runInfo = kit.el("header", "run-info");
    this.runInfo.append(this.levelName, facts);

    this.bannerTitle = kit.el("div", "banner-title");
    this.bannerSubtitle = kit.el("div", "banner-subtitle");
    this.bannerMedals = kit.tagged("div", "banner-medals", "medal-row");
    this.medalChips = MEDAL_KINDS.map((kind) => {
      const root = kit.tagged("span", `medal-${kind}`, "medal");
      const star = kit.el("span", "medal-star", "★");
      star.setAttribute("aria-hidden", "true");
      const label = kit.el("span", "medal-label");
      const status = kit.el("span", "sr-only");
      root.append(star, label, status);
      this.bannerMedals.append(root);
      return { root, label, status };
    });
    this.bannerAction = kit.button("", "banner-action", () => {
      callbacks.onBannerAction?.();
    });
    this.bannerLevels = kit.button("LEVELS", "banner-levels", () => {
      callbacks.onOpenLevelBoard?.();
    });
    this.bannerMenu = kit.button("MAIN MENU", "banner-menu", () => {
      callbacks.onOpenMainMenu?.();
    });
    const choices = kit.el("div", "banner-choices");
    choices.append(this.bannerAction, this.bannerLevels, this.bannerMenu);
    const bannerBox = kit.el("div", "banner-box");
    bannerBox.append(
      this.bannerTitle,
      this.bannerSubtitle,
      this.bannerMedals,
      choices,
    );
    this.banner = kit.tagged("div", "banner", "banner banner--hidden");
    this.banner.setAttribute("role", "status");
    this.banner.setAttribute("aria-live", "polite");
    this.banner.append(bannerBox);

    this.pauseButton = kit.iconButton(
      "btn-pause",
      { label: "P", shortcut: "P" },
      () => {
        callbacks.onTogglePause?.();
      },
    );
    this.pauseButton.show("pause", "Pause");
    this.menuButton = kit.iconButton(
      "btn-menu",
      { label: "Esc", shortcut: "Escape" },
      () => {
        callbacks.onToggleMenu?.();
      },
    );
    this.menuButton.root.setAttribute("aria-haspopup", "dialog");
    this.setMenuOpen(false);
    this.buttons = kit.el("div", "hud-buttons");
    this.buttons.append(this.pauseButton.root, this.menuButton.root);
  }

  /** The Run behind the title screen has not begun, so there is nothing to pause. */
  setOnTitle(isOnTitle: boolean): void {
    setHidden(this.pauseButton.root, isOnTitle);
  }

  setMenuOpen(open: boolean): void {
    this.menuButton.show(open ? "close" : "menu", open ? "Close" : "Menu");
    setFlag(this.menuButton.root, "aria-expanded", open);
  }

  update(snapshot: HudSnapshot): void {
    setText(this.score, snapshot.scoreText);
    setText(
      this.scoreZeros,
      "0".repeat(Math.max(0, SCORE_DIGITS - String(snapshot.score).length)),
    );
    setText(this.highScore, snapshot.highScoreText);
    setText(this.lives, String(snapshot.lives));
    setText(this.bonus, snapshot.bonusMultiplierText);
    setHidden(this.bonus, snapshot.bonusMultiplier <= 1);
    setText(this.act, snapshot.actLabel);
    setText(this.level, snapshot.levelLabel);
    setText(this.levelName, snapshot.levelName);
    for (const { letter, collected } of snapshot.pearlSlots) {
      this.pearlLetters
        .get(letter)
        ?.classList.toggle("pearl-letter--collected", collected);
    }
    setHidden(this.clock, !snapshot.hasClock);
    setText(this.time, String(snapshot.timeSeconds));
    setBarPercent(this.timeFill, snapshot.timePercent);
    this.clock.classList.toggle("clock--low", snapshot.lowTime);
    this.updateBoss(snapshot.boss);
    this.updatePushes(snapshot.pushes);

    this.pauseButton.show(
      snapshot.paused ? "play" : "pause",
      snapshot.paused ? "Resume" : "Pause",
    );
    // A Level begins, or the Run stands still: time to read what the two buttons are.
    this.buttons.classList.toggle(
      "hud-buttons--named",
      snapshot.banner.kind === "ready" ||
        snapshot.banner.position === "center_modal",
    );
    this.updateBanner(snapshot.banner);
  }

  private updatePushes(pushes: HudSnapshot["pushes"]): void {
    setHidden(this.pushes, pushes === null);
    if (pushes === null) {
      return;
    }
    const { pushes: total, pushesLeft } = pushes;
    setAttr(
      this.pushes,
      "aria-label",
      `${String(pushesLeft)} of ${String(total)} pushes left`,
    );
    while (this.pushPips.childElementCount < total) {
      this.pushPips.append(this.kit.el("span", "pip push-pip"));
    }
    for (const [i, pip] of [...this.pushPips.children].entries()) {
      pip.classList.toggle("push-pip--left", i < pushesLeft);
      pip.classList.toggle("push-pip--unused", i >= total);
    }
  }

  private updateBoss(boss: HudSnapshot["boss"]): void {
    setHidden(this.boss, boss === null);
    if (boss === null) {
      return;
    }
    const { hp, maxHp, shielded } = boss;
    for (const [i, pip] of this.bossPips.entries()) {
      pip.classList.toggle("boss-pip--intact", i < hp);
      pip.classList.toggle("boss-pip--shielded", shielded && i < hp);
    }
    const hpText = `${String(hp)}/${String(maxHp)}`;
    setText(this.bossHp, shielded ? `${hpText} SHIELD` : hpText);
  }

  private updateBanner(banner: HudSnapshot["banner"]): void {
    const look = banner.position === "none" ? "hidden" : banner.position;
    setClassName(this.banner, `banner banner--${look}`);
    setAttr(this.banner, "data-banner-kind", banner.kind);
    setText(this.bannerTitle, banner.title);
    setText(this.bannerSubtitle, banner.subtitle);
    setHidden(this.bannerMedals, banner.medals.length === 0);
    for (const [i, medal] of banner.medals.entries()) {
      const chip = this.medalChips[i];
      if (chip !== undefined) {
        setClassName(chip.root, `medal medal--${medal.status}`);
        setText(chip.label, medal.label);
        setText(chip.status, ` (${MEDAL_STATUS_TEXT[medal.status]})`);
      }
    }
    setHidden(this.bannerAction, !banner.showAction);
    setText(this.bannerAction, banner.actionLabel);
    // While the Run stands still there is time to pick another Level, or to leave.
    const standsStill = banner.position === "center_modal";
    setHidden(this.bannerLevels, !standsStill);
    setHidden(this.bannerMenu, !standsStill);
  }

  /** A word, and small marks to count. */
  private pipRow(
    testId: string,
    label: string,
    ...pips: readonly HTMLElement[]
  ): HTMLElement {
    const row = this.kit.tagged("div", testId, "pip-row");
    row.hidden = true;
    row.append(this.kit.el("span", "pip-row-label", label));
    if (pips.length > 0) {
      const group = this.kit.el("span", "pips");
      group.append(...pips);
      row.append(group);
    }
    return row;
  }
}
