import type {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  RulesConfig,
  RulesOverrides,
} from "./rules.js";

export type CardinalDir = "up" | "down" | "left" | "right";
export type GameMode = "classic" | "showcase";
export type RunPhase =
  | "ready"
  | "playing"
  | "player_dying"
  | "level_clear"
  | "run_won"
  | "game_over";
export type ClassicAct = 1 | 2 | 3 | 4;
export type BossPhase = 1 | 2 | 3;
export type BonusMultiplier = 1 | 2 | 3 | 4 | 5;
export type PearlLetter = "P" | "E" | "A" | "R" | "L";

export type BubbleKind =
  | "clear"
  | "bounce1"
  | "bounce2"
  | "bounce3"
  | "dynamite_std"
  | "dynamite_super"
  | "jewel";

export type DynamiteKind = "dynamite_std" | "dynamite_super";

export type BossAmmoKind =
  "bounce1" | "bounce2" | "bounce3" | "dynamite_std" | "dynamite_super";

export type EnemyArchetype = "urchin" | "crab" | "squid" | "jelly";
export type EnemyLifecycleState =
  "incubating" | "active" | "trapped" | "eliminated";
export type EnemyTelegraphKind = "push" | "spit";

export type DrifterKind = "pearl" | "freeze" | "invis";
export type CurrentDir = CardinalDir | null;

export type LevelTheme =
  | "act1_shallows"
  | "act2_coral"
  | "act3_kelp"
  | "act4_abyss"
  | "showcase_biolum"
  | "showcase_volcanic";

export type MusicTrackId = "act1" | "act2" | "act3" | "act4" | "kraken";

export type SlamPattern =
  "single_cardinal" | "double_perpendicular" | "triple_aimed";

export type BossSlamLaneId = "N" | "S" | "W" | "E";

export interface GridCoord {
  readonly x: number;
  readonly y: number;
}

export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

export interface EnemySpawn {
  readonly archetype: EnemyArchetype;
  readonly x: number;
  readonly y: number;
  readonly spawnDelayTicks?: number;
}

export interface BossPhaseConfig {
  readonly phase: BossPhase;
  readonly currentGrid: readonly string[];
  readonly slamIntervalTicks: number;
  readonly slamPattern: SlamPattern;
  readonly ammoPool: readonly BossAmmoKind[];
  readonly minionWave: readonly EnemySpawn[];
}

export interface BossConfig {
  readonly kind: "abyssal_kraken";
  readonly anchorX: number;
  readonly anchorY: number;
  readonly width: number;
  readonly height: number;
  readonly maxHp: 3;
  readonly shieldTicks: 60;
  readonly slamTelegraphTicks: 60;
  readonly slamLanes: {
    readonly N: readonly GridCoord[];
    readonly S: readonly GridCoord[];
    readonly W: readonly GridCoord[];
    readonly E: readonly GridCoord[];
  };
  readonly ammoSpawners: readonly GridCoord[];
  readonly minActiveAmmo: 4;
  readonly refillIntervalTicks: 180;
  readonly emergencyRefillTicks: 60;
  readonly phases: readonly [BossPhaseConfig, BossPhaseConfig, BossPhaseConfig];
}

interface LevelDefinitionBase {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly order: number;
  readonly name: string;
  readonly theme: LevelTheme;
  readonly musicTrack: MusicTrackId;
  readonly width: typeof ARENA_WIDTH;
  readonly height: typeof ARENA_HEIGHT;
  readonly grid: readonly string[];
  readonly enemies: readonly EnemySpawn[];
  readonly parSeconds: number;
  readonly parTimeBonus: number;
  readonly rulesOverrides?: RulesOverrides;
}

export interface ClassicLevelDefinition extends LevelDefinitionBase {
  readonly mode: "classic";
  readonly act: ClassicAct;
}

export interface ShowcaseLevelDefinition extends LevelDefinitionBase {
  readonly mode: "showcase";
  readonly currentGrid?: readonly string[];
  readonly boss?: BossConfig;
}

export type LevelDefinition = ClassicLevelDefinition | ShowcaseLevelDefinition;

export interface CreateInitialRunStateOptions {
  readonly mode: GameMode;
  readonly seed: number;
  readonly startLevelIndex?: number;
  readonly rulesOverrides?: RulesOverrides;
}

export interface Intent {
  readonly move: CardinalDir | null;
  readonly push: boolean;
}

export type PollIntentResult =
  | { readonly kind: "intent"; readonly intent: Intent }
  | { readonly kind: "waiting" };

export interface InputController {
  pollIntent(state: Readonly<RunState>, tick: number): PollIntentResult;
  start?(state: Readonly<RunState>): void;
  dispose?(): void;
}

export interface PipState {
  readonly x: number;
  readonly y: number;
  readonly facing: CardinalDir;
  readonly alive: boolean;
  readonly invulnTicks: number;
  readonly invisTicks: number;
  readonly pushCooldownTicks: number;
  readonly pushBufferTicks: number;
  readonly pushBufferedDir: CardinalDir | null;
}

export interface RestingBubble {
  readonly entityId: number;
  readonly kind: BubbleKind;
  readonly x: number;
  readonly y: number;
  readonly fuseTicksRemaining?: number;
}

export interface SlidingBubble {
  readonly entityId: number;
  readonly kind: BubbleKind;
  readonly x: number;
  readonly y: number;
  readonly dir: CardinalDir;
  readonly remainingBounces: number;
  readonly launchGraceTicks: number;
  readonly startMultiplier: BonusMultiplier;
  readonly slideKills: number;
  readonly currentDeflections: number;
  readonly fuseTicksRemaining?: number;
}

export interface ArenaBubblesState {
  readonly resting: readonly (readonly (RestingBubble | null)[])[];
  readonly sliding: readonly SlidingBubble[];
}

export interface EnemyState {
  readonly entityId: number;
  readonly archetype: EnemyArchetype;
  readonly state: EnemyLifecycleState;
  readonly x: number;
  readonly y: number;
  readonly dir: CardinalDir;
  readonly stateTicks: number;
  readonly cooldownTicks: number;
  readonly telegraphKind?: EnemyTelegraphKind;
  readonly telegraphTicksRemaining?: number;
  readonly pushTarget?: GridCoord;
}

export interface InkTrapState {
  readonly entityId: number;
  readonly x: number;
  readonly y: number;
  readonly dir: CardinalDir;
  readonly hasBounced: boolean;
  readonly ownerId: number;
}

export type DrifterState =
  | {
      readonly entityId: number;
      readonly kind: "pearl";
      readonly letter: PearlLetter;
      readonly x: number;
      readonly y: number;
      readonly spawnTick: number;
    }
  | {
      readonly entityId: number;
      readonly kind: "freeze" | "invis";
      readonly x: number;
      readonly y: number;
      readonly spawnTick: number;
    };

export interface ExplosionTile {
  readonly x: number;
  readonly y: number;
  readonly ticksRemaining: number;
  readonly isCore: boolean;
}

export interface BossSlamState {
  readonly status: "idle" | "telegraphing" | "striking";
  readonly activeLanes: readonly BossSlamLaneId[];
  readonly ticksRemaining: number;
}

export interface BossState {
  readonly kind: "abyssal_kraken";
  readonly anchorX: number;
  readonly anchorY: number;
  readonly width: number;
  readonly height: number;
  readonly hp: number;
  readonly maxHp: 3;
  readonly phase: BossPhase;
  readonly shieldTicks: number;
  readonly slamState: BossSlamState;
  readonly ammoSpawnTimerTicks: number;
  readonly nextAmmoSpawnerIndex: number;
  readonly nextAmmoPoolIndex: number;
}

export interface ArenaState {
  readonly width: typeof ARENA_WIDTH;
  readonly height: typeof ARENA_HEIGHT;
  readonly theme: LevelTheme;
  readonly musicTrack: MusicTrackId;
  readonly walls: readonly (readonly boolean[])[];
  readonly pipSpawn: GridCoord;
  readonly pip: PipState;
  readonly bubbles: ArenaBubblesState;
  readonly enemies: readonly EnemyState[];
  readonly inkTraps: readonly InkTrapState[];
  readonly drifters: readonly DrifterState[];
  readonly explosions: readonly ExplosionTile[];
  readonly drifterSpawnTimerTicks: number;
  readonly levelTicksRemaining: number;
  readonly parTicks: number;
  readonly parTimeBonus: number;
  readonly nextEntityId: number;
  readonly currentGrid?: readonly (readonly CurrentDir[])[];
  readonly boss?: BossState;
}

interface RunStateBase {
  readonly phase: RunPhase;
  readonly rulesVersion: string;
  readonly rules: RulesConfig;
  readonly levels: readonly LevelDefinition[];
  readonly runRulesOverrides?: RulesOverrides;
  readonly levelIndex: number;
  readonly levelId: string;
  readonly score: number;
  readonly lives: number;
  readonly nextExtraLifeScore: number;
  readonly bonusMultiplier: BonusMultiplier;
  readonly pearlProgress: readonly PearlLetter[];
  readonly rngState: number;
  readonly tick: number;
  readonly phaseTicksRemaining: number;
  readonly arena: ArenaState;
}

export interface ClassicRunState extends RunStateBase {
  readonly mode: "classic";
  readonly act: ClassicAct;
}

export interface ShowcaseRunState extends RunStateBase {
  readonly mode: "showcase";
}

export type RunState = ClassicRunState | ShowcaseRunState;

export type ClassicSimEvent =
  | {
      readonly type: "pipMoved";
      readonly tick: number;
      readonly x: number;
      readonly y: number;
      readonly dir: CardinalDir;
    }
  | {
      readonly type: "bubblePushed";
      readonly tick: number;
      readonly entityId: number;
      readonly kind: BubbleKind;
      readonly x: number;
      readonly y: number;
      readonly dir: CardinalDir;
    }
  | {
      readonly type: "bubblePushBlocked";
      readonly tick: number;
      readonly entityId: number;
      readonly kind: BubbleKind;
      readonly x: number;
      readonly y: number;
      readonly dir: CardinalDir;
    }
  | {
      readonly type: "bubbleBounced";
      readonly tick: number;
      readonly entityId: number;
      readonly kind: BubbleKind;
      readonly x: number;
      readonly y: number;
      readonly dir: CardinalDir;
      readonly remainingBounces: number;
    }
  | {
      readonly type: "bubbleStopped";
      readonly tick: number;
      readonly entityId: number;
      readonly kind: BubbleKind;
      readonly x: number;
      readonly y: number;
    }
  | {
      readonly type: "bubblePopped";
      readonly tick: number;
      readonly entityId: number;
      readonly kind: BubbleKind;
      readonly x: number;
      readonly y: number;
      readonly points: number;
      readonly reason: "blocked_push" | "blast" | "boss_armor";
    }
  | {
      readonly type: "dynamiteFuseLit";
      readonly tick: number;
      readonly entityId: number;
      readonly kind: DynamiteKind;
      readonly x: number;
      readonly y: number;
      readonly fuseTicks: number;
    }
  | {
      readonly type: "dynamiteDetonated";
      readonly tick: number;
      readonly entityId: number;
      readonly kind: DynamiteKind;
      readonly x: number;
      readonly y: number;
      readonly blastTiles: readonly GridCoord[];
    }
  | {
      readonly type: "enemyCrushed";
      readonly tick: number;
      readonly entityId: number;
      readonly archetype: EnemyArchetype;
      readonly x: number;
      readonly y: number;
      readonly points: number;
      readonly comboCount: number;
      /** How often the Bubble rebounded before it hit. More than 0 is a Bank Shot. */
      readonly bounces: number;
      readonly multiplier: BonusMultiplier;
    }
  | {
      readonly type: "enemyTrapped";
      readonly tick: number;
      readonly entityId: number;
      readonly archetype: EnemyArchetype;
      readonly x: number;
      readonly y: number;
      readonly source: "ink_trap" | "freeze" | "jewel_fusion" | "pearl";
    }
  | {
      readonly type: "enemyFreed";
      readonly tick: number;
      readonly entityId: number;
      readonly archetype: EnemyArchetype;
      readonly x: number;
      readonly y: number;
    }
  | {
      readonly type: "inkTrapFired";
      readonly tick: number;
      readonly entityId: number;
      readonly ownerId: number;
      readonly x: number;
      readonly y: number;
      readonly dir: CardinalDir;
    }
  | {
      readonly type: "jewelFused";
      readonly tick: number;
      readonly tiles: readonly GridCoord[];
      readonly points: number;
      readonly pattern: "edge" | "interior_l" | "interior_line";
    }
  | {
      readonly type: "drifterSpawned";
      readonly tick: number;
      readonly entityId: number;
      readonly kind: DrifterKind;
      readonly x: number;
      readonly y: number;
      readonly letter?: PearlLetter;
    }
  | {
      readonly type: "drifterCollected";
      readonly tick: number;
      readonly entityId: number;
      readonly kind: DrifterKind;
      readonly x: number;
      readonly y: number;
      readonly points: number;
      readonly letter?: PearlLetter;
      readonly pearlCompleted?: boolean;
    }
  | {
      readonly type: "extraLife";
      readonly tick: number;
      readonly lives: number;
      readonly reason: "score_threshold" | "pearl_completed";
    }
  | {
      readonly type: "pipDied";
      readonly tick: number;
      readonly x: number;
      readonly y: number;
      readonly cause:
        "enemy" | "bubble" | "blast" | "ink_trap" | "tentacle_slam";
    }
  | {
      readonly type: "pipRespawned";
      readonly tick: number;
      readonly x: number;
      readonly y: number;
      readonly lives: number;
    }
  | {
      readonly type: "levelCleared";
      readonly tick: number;
      readonly levelId: string;
      readonly timeBonus: number;
      readonly score: number;
    }
  | {
      readonly type: "runWon";
      readonly tick: number;
      readonly levelId: string;
      readonly score: number;
    }
  | {
      readonly type: "gameOver";
      readonly tick: number;
      readonly levelId: string;
      readonly score: number;
    };

export type ShowcaseSimEvent =
  | {
      readonly type: "currentDeflect";
      readonly tick: number;
      readonly entityId: number;
      readonly x: number;
      readonly y: number;
      readonly fromDir: CardinalDir;
      readonly toDir: CardinalDir;
      readonly deflections: number;
    }
  | {
      readonly type: "currentsShifted";
      readonly tick: number;
      readonly phase: BossPhase;
    }
  | {
      readonly type: "bossTelegraph";
      readonly tick: number;
      readonly lanes: readonly BossSlamLaneId[];
      readonly ticksRemaining: number;
    }
  | {
      readonly type: "bossSlam";
      readonly tick: number;
      readonly lanes: readonly BossSlamLaneId[];
      readonly tiles: readonly GridCoord[];
    }
  | {
      readonly type: "bossDamaged";
      readonly tick: number;
      readonly hpRemaining: number;
      readonly source: "ricochet_bubble" | "dynamite_blast";
      readonly x: number;
      readonly y: number;
    }
  | {
      readonly type: "bossPhaseChanged";
      readonly tick: number;
      readonly phase: BossPhase;
    }
  | {
      readonly type: "bossDefeated";
      readonly tick: number;
      readonly score: number;
    }
  | {
      readonly type: "ammoRespawned";
      readonly tick: number;
      readonly entityId: number;
      readonly kind: BossAmmoKind;
      readonly x: number;
      readonly y: number;
    };

export type SimEvent = ClassicSimEvent | ShowcaseSimEvent;

export interface StepResult {
  readonly state: RunState;
  readonly events: readonly SimEvent[];
}
