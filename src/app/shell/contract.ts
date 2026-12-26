import type {
  AgentPacingMode,
  PinnedAgentModel,
  ReasoningEffort,
} from "../../controllers/index.js";
import type { CameraMode, RendererKind } from "../../render/index.js";
import type { GameMode } from "../../sim/index.js";
import type { LevelBoardSnapshot } from "../levelBoard.js";
import type { AgentHudSnapshot } from "../agentHud.js";
import type { HudSnapshot } from "../hudState.js";
import type { ReefRadarSnapshot } from "../reefRadar.js";

export type ReducedMotionPreference = "auto" | "on" | "off";
/**
 * Whose best Run of the Level to race. If there is none, the other one swims along.
 */
export type GhostChoice = "best" | "agent" | "off";
export type ReplaySpeed = 1 | 2 | 4;

export interface ReplayUiState {
  readonly active: boolean;
  readonly speed: ReplaySpeed;
  readonly statusText: string;
}

export interface ShellUiSettings {
  readonly scaling: "integer" | "fit";
  readonly scanlines: boolean;
  readonly reducedMotion: ReducedMotionPreference;
  readonly masterVolume: number;
  readonly musicVolume: number;
  readonly sfxVolume: number;
  readonly renderer?: RendererKind;
  readonly cameraMode?: CameraMode;
  readonly quality?: "high" | "balanced";
  readonly showRadar?: boolean;
  readonly ghost?: GhostChoice;
}

export interface GameShellCallbacks {
  readonly onTogglePause?: () => void;
  /** Open the menu, or close it and play on. */
  readonly onToggleMenu?: () => void;
  readonly onToggleMute?: () => void;
  readonly onRestartRun?: () => void;
  readonly onBannerAction?: () => void;
  readonly onSkipShot?: () => void;
  readonly onSelectRenderer?: (kind: RendererKind) => void;
  readonly onChangeSettings?: (patch: Partial<ShellUiSettings>) => void;
  readonly onOpenAgentDrawer?: () => void;
  readonly onAgentStart?: () => void;
  readonly onAgentPauseToggle?: () => void;
  readonly onAgentStep?: () => void;
  readonly onAgentStop?: () => void;
  readonly onAgentTakeOver?: () => void;
  readonly onAgentChangeModel?: (model: PinnedAgentModel) => void;
  readonly onAgentChangeReasoning?: (effort: ReasoningEffort) => void;
  readonly onAgentChangePacing?: (pacing: AgentPacingMode) => void;
  readonly onAgentChangeStrategyPrompt?: (prompt: string) => void;
  readonly onAgentChangeMaxRunUsd?: (maxRunUsd: number) => void;
  readonly onExportReplay?: () => void;
  readonly onLoadReplayJson?: (json: string) => void;
  readonly onLoadReplayError?: (message: string) => void;
  readonly onChangeReplaySpeed?: (speed: ReplaySpeed) => void;
  readonly onStopReplay?: () => void;
  readonly onOpenLevelBoard?: () => void;
  /** Leave the Run for the title screen. */
  readonly onOpenMainMenu?: () => void;
  readonly onStartDaily?: () => void;
  /** Without a number it is the first one that is still to be solved. */
  readonly onStartTrickShots?: (index: number) => void;
  readonly onStartLevel?: (mode: GameMode, levelIndex: number) => void;
  readonly onTitleStartClassic?: () => void;
  readonly onTitleStartShowcase?: () => void;
  readonly onTitleOpenReplay?: () => void;
  readonly onTitleOpenAgent?: () => void;
  readonly onTitleOpenSettings?: () => void;
}

export interface GameShellHandle {
  readonly root: HTMLElement;
  readonly arenaMount: HTMLElement;
  updateHud(snapshot: HudSnapshot): void;
  /** Show threats outside the picture. Retro has no radar and ignores it. */
  updateRadar(
    snapshot: ReefRadarSnapshot,
    visible: boolean,
    reducedMotion: boolean,
  ): void;
  updateAgentHud(snapshot: AgentHudSnapshot): void;
  updateSettings(settings: ShellUiSettings): void;
  updateReplay(replay: ReplayUiState): void;
  setSettingsOpen(open: boolean): void;
  isSettingsOpen(): boolean;
  setAgentDrawerOpen(open: boolean): void;
  isAgentDrawerOpen(): boolean;
  setReplayOpen(open: boolean): void;
  isReplayOpen(): boolean;
  setMenuOpen(open: boolean): void;
  isMenuOpen(): boolean;
  updateLevelBoard(board: LevelBoardSnapshot): void;
  setLevelBoardOpen(open: boolean): void;
  isLevelBoardOpen(): boolean;
  setTitleScreenVisible(visible: boolean): void;
  isTitleScreenVisible(): boolean;
  /** Put the keyboard on the menu of the title screen. */
  focusTitleMenu(): void;
  /**
   * Clear the picture for a shot of the Level: black bars and a way to skip it. While
   * paused, the HUD with its Resume button is back.
   */
  setShotVisible(visible: boolean, paused?: boolean): void;
  stepTitleAnimation(): void;
  dispose(): void;
}
