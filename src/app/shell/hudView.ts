import { PEARL_LETTERS, type PearlLetter } from "../../sim/index.js";
import type { HudSnapshot } from "../hudState.js";
import { MEDAL_KINDS, type MedalView } from "../medals.js";
import type { GameShellCallbacks } from "./contract.js";
import type { ControlKit } from "./controlKit.js";
import {
  setAttr,
  setBarPercent,
  setClassName,
  setFlag,
  setHidden,
  setText,
  setValue,
} from "../dom.js";

const LIFE_PIPS = 3;
const BOSS_PIPS = 3;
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
 * The live readouts of a Run, the banner over the Arena and the buttons that steer the Run.
 * A layout decides where each part goes, and may leave one out.
 */
export class HudView {
  readonly score: HTMLElement;
  readonly highScore: HTMLElement;
  readonly lives: HTMLElement;
  readonly lifePips: HTMLElement;
  readonly bonus: HTMLElement;
  readonly pearls: HTMLElement;
  readonly act: HTMLElement;
  readonly level: HTMLElement;
  readonly levelName: HTMLElement;
  readonly timePanel: HTMLElement;
  readonly bossPanel: HTMLElement;
  /** The pushes that are left in a Trick Shot. */
  readonly pushPanel: HTMLElement;
  readonly banner: HTMLElement;
  readonly modeSelect: HTMLSelectElement;
  readonly pauseButton: HTMLButtonElement;
  readonly muteButton: HTMLButtonElement;
  readonly restartButton: HTMLButtonElement;
  private readonly pearlChips = new Map<PearlLetter, HTMLElement>();
  private readonly time: HTMLElement;
  private readonly timeFill: HTMLElement;
  private readonly bossHp: HTMLElement;
  private readonly bossFill: HTMLElement;
  private readonly bossPips: readonly HTMLElement[];
  private readonly bannerTitle: HTMLElement;
  private readonly bannerSubtitle: HTMLElement;
  private readonly bannerMedals: HTMLElement;
  private readonly pushPips: HTMLElement;
  private readonly medalChips: readonly MedalChip[];
  private readonly bannerAction: HTMLButtonElement;
  private readonly bannerLevels: HTMLButtonElement;
  private readonly bannerMenu: HTMLButtonElement;

  constructor(
    private readonly kit: ControlKit,
    callbacks: GameShellCallbacks,
  ) {
    const p = kit.prefix;
    const value = (testId: string, initial: string): HTMLElement =>
      kit.tagged("div", testId, `${p}-hud-value`, initial);
    this.score = value("hud-score", "0");
    this.highScore = value("hud-high-score", "0");
    this.lives = value("hud-lives", "x3");
    this.bonus = value("hud-multiplier", "x1");
    this.lifePips = kit.el("div", "modern-life-pips");
    for (let i = 0; i < LIFE_PIPS; i += 1) {
      this.lifePips.append(
        kit.el("span", "modern-life-diamond modern-life-diamond--active"),
      );
    }

    this.pearls = kit.tagged("div", "hud-pearl", `${p}-pearl-strip`);
    for (const letter of PEARL_LETTERS) {
      const chip = kit.el("span", `${p}-pearl-chip`, letter);
      chip.setAttribute("data-letter", letter);
      this.pearlChips.set(letter, chip);
      this.pearls.append(chip);
    }

    const badge = kit.pick("mac-hud-badge", "modern-badge");
    this.act = kit.tagged("span", "hud-act", badge, "ACT 1");
    this.level = kit.tagged("span", "hud-level", badge, "LV 1/3");
    this.levelName = kit.tagged("div", "hud-level-name", `${p}-level-name`, "");

    this.time = kit.tagged("span", "hud-time", `${p}-time-text`, "60s");
    this.timeFill = kit.tagged("div", "hud-time-bar", `${p}-time-fill`);
    this.timePanel = this.buildTimePanel();

    this.bossHp = kit.tagged(
      "div",
      "hud-boss-hp",
      kit.pick("mac-hud-value", "modern-boss-hp-text"),
      "3/3",
    );
    this.bossFill = kit.tagged("div", "hud-boss-fill", "modern-boss-fill");
    this.bossPips = Array.from({ length: BOSS_PIPS }, () =>
      kit.el("span", "modern-boss-pip modern-boss-pip--intact"),
    );
    this.bossPanel = this.buildBossPanel();

    this.pushPips = kit.el("span", "push-pips");
    this.pushPanel = kit.tagged("div", "hud-pushes", "push-panel");
    this.pushPanel.setAttribute("role", "img");
    this.pushPanel.hidden = true;
    this.pushPanel.append(
      kit.el("span", "push-label", "PUSHES"),
      this.pushPips,
    );

    this.bannerTitle = kit.el("div", `${p}-banner-title`);
    this.bannerSubtitle = kit.el("div", `${p}-banner-subtitle`);
    this.bannerMedals = kit.tagged("div", "banner-medals", "medal-row");
    this.medalChips = MEDAL_KINDS.map((kind) => {
      const root = kit.tagged("span", `medal-${kind}`, "medal");
      const disc = kit.el("span", "medal-disc", "★");
      disc.setAttribute("aria-hidden", "true");
      const label = kit.el("span", "medal-label");
      const status = kit.el("span", "medal-status");
      root.append(disc, label, status);
      this.bannerMedals.append(root);
      return { root, label, status };
    });
    this.bannerAction = kit.button(
      "",
      "banner-action",
      () => {
        callbacks.onBannerAction?.();
      },
      `${p}-banner-action`,
    );
    this.bannerLevels = kit.button(
      "LEVELS",
      "banner-levels",
      () => {
        callbacks.onOpenLevelBoard?.();
      },
      `${p}-banner-action`,
    );
    this.bannerMenu = kit.button(
      "MAIN MENU",
      "banner-menu",
      () => {
        callbacks.onOpenMainMenu?.();
      },
      `${p}-banner-action`,
    );
    const bannerBox = kit.el("div", `${p}-banner-box`);
    bannerBox.append(
      this.bannerTitle,
      this.bannerSubtitle,
      this.bannerMedals,
      this.bannerAction,
      this.bannerLevels,
      this.bannerMenu,
    );
    this.banner = kit.el("div", `${p}-banner ${p}-banner--hidden`);
    this.banner.setAttribute("role", "status");
    this.banner.setAttribute("aria-live", "polite");
    this.banner.append(bannerBox);

    this.modeSelect = kit.select(
      "setting-mode",
      kit.pick("mac-select mac-mode-select", "modern-select"),
      [
        { value: "classic", label: "Classic" },
        { value: "showcase", label: "Showcase" },
        { value: "daily", label: "Daily" },
        { value: "tricks", label: "Tricks" },
      ],
      (mode) => {
        if (mode === "daily") {
          callbacks.onStartDaily?.();
        } else if (mode === "tricks") {
          callbacks.onStartTrickShots?.();
        } else {
          callbacks.onSelectMode?.(
            mode === "showcase" ? "showcase" : "classic",
          );
        }
      },
      "Game Mode",
    );
    const buttonClass = kit.pick("", "modern-util-btn");
    this.pauseButton = kit.button(
      "Pause",
      "btn-pause",
      () => {
        callbacks.onTogglePause?.();
      },
      buttonClass,
    );
    this.pauseButton.setAttribute("aria-pressed", "false");
    this.muteButton = kit.button(
      "Mute",
      "btn-mute",
      () => {
        callbacks.onToggleMute?.();
      },
      buttonClass,
    );
    this.muteButton.setAttribute("aria-pressed", "false");
    this.restartButton = kit.button(
      "New Run",
      "btn-restart",
      () => {
        callbacks.onRestartRun?.();
      },
      buttonClass,
    );
  }

  update(snapshot: HudSnapshot): void {
    const p = this.kit.prefix;
    setValue(this.modeSelect, snapshot.course);
    setText(this.score, snapshot.scoreText);
    setText(this.highScore, snapshot.highScoreText);
    setText(this.lives, snapshot.livesText);
    for (const [i, pip] of [...this.lifePips.children].entries()) {
      pip.classList.toggle("modern-life-diamond--active", i < snapshot.lives);
    }
    setText(this.bonus, snapshot.bonusMultiplierText);
    this.bonus.classList.toggle(
      "modern-multiplier--boosted",
      snapshot.bonusMultiplier > 1,
    );
    setText(this.act, snapshot.actLabel);
    setText(this.level, snapshot.levelLabel);
    setText(this.levelName, snapshot.levelName);
    for (const { letter, collected } of snapshot.pearlSlots) {
      this.pearlChips
        .get(letter)
        ?.classList.toggle(`${p}-pearl-chip--collected`, collected);
    }
    setHidden(this.timePanel, !snapshot.hasClock);
    setText(this.time, snapshot.timeText);
    setBarPercent(this.timeFill, snapshot.timePercent);
    this.timePanel.classList.toggle(`${p}-hud-panel--urgent`, snapshot.lowTime);
    this.updateBoss(snapshot.boss);
    this.updatePushes(snapshot.pushes);

    setText(this.pauseButton, snapshot.paused ? "Resume" : "Pause");
    setFlag(this.pauseButton, "aria-pressed", snapshot.paused);
    setText(this.muteButton, snapshot.muted ? "Unmute" : "Mute");
    setFlag(this.muteButton, "aria-pressed", snapshot.muted);
    this.updateBanner(snapshot.banner);
  }

  private updatePushes(pushes: HudSnapshot["pushes"]): void {
    setHidden(this.pushPanel, pushes === null);
    if (pushes === null) {
      return;
    }
    const { pushes: total, pushesLeft } = pushes;
    setAttr(
      this.pushPanel,
      "aria-label",
      `${String(pushesLeft)} of ${String(total)} pushes left`,
    );
    while (this.pushPips.childElementCount < total) {
      this.pushPips.append(this.kit.el("span", "push-pip"));
    }
    for (const [i, pip] of [...this.pushPips.children].entries()) {
      pip.classList.toggle("push-pip--left", i < pushesLeft);
      pip.classList.toggle("push-pip--unused", i >= total);
    }
  }

  private updateBoss(boss: HudSnapshot["boss"]): void {
    setHidden(this.bossPanel, boss === null);
    if (boss === null) {
      return;
    }
    const { hp, maxHp, shielded } = boss;
    const percent = (hp / Math.max(1, maxHp)) * 100;
    setBarPercent(this.bossFill, Math.max(0, Math.min(100, percent)));
    for (const [i, pip] of this.bossPips.entries()) {
      pip.classList.toggle("modern-boss-pip--intact", i < hp);
      pip.classList.toggle("modern-boss-pip--shielded", shielded && i < hp);
    }
    const hpText = `${String(hp)}/${String(maxHp)}`;
    setText(this.bossHp, shielded ? `${hpText} SHIELD` : hpText);
  }

  private updateBanner(banner: HudSnapshot["banner"]): void {
    const base = `${this.kit.prefix}-banner`;
    const look = banner.position === "none" ? "hidden" : banner.position;
    setClassName(this.banner, `${base} ${base}--${look}`);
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

  private buildTimePanel(): HTMLElement {
    const { kit } = this;
    const track = kit.el("div", `${kit.prefix}-time-track`);
    track.append(this.timeFill);
    if (kit.prefix === "mac") {
      const panel = kit.el("div", "mac-hud-panel");
      const label = kit.el("span", "mac-hud-label", "TIME BONUS");
      panel.append(label, this.time, track);
      return panel;
    }
    const head = kit.el("div", "modern-stage-row");
    head.append(kit.el("span", "modern-hud-label", "Time"), this.time);
    const panel = kit.el("div", "modern-time-editorial");
    panel.append(head, track);
    return panel;
  }

  private buildBossPanel(): HTMLElement {
    const { kit } = this;
    const panel = kit.tagged(
      "div",
      "hud-boss-panel",
      kit.pick("mac-hud-panel mac-boss-panel", "modern-boss-editorial"),
    );
    panel.hidden = true;
    if (kit.prefix === "mac") {
      panel.append(kit.el("div", "mac-hud-label", "KRAKEN HP"), this.bossHp);
      return panel;
    }
    const track = kit.el("div", "modern-boss-track");
    track.append(this.bossFill);
    const pips = kit.el("div", "modern-boss-pips");
    pips.append(...this.bossPips);
    const meta = kit.el("div", "modern-boss-meta");
    meta.append(pips, this.bossHp);
    panel.append(
      kit.el("div", "modern-boss-title", "ABYSSAL KRAKEN"),
      track,
      meta,
    );
    return panel;
  }
}
