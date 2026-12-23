# Tide Poppers

Core domain language for our clean-room, retro-inspired underwater maze-arcade game and its Agent Run mode.

## Core Loop

**Level**:
An authored stage blueprint specifying the initial grid layout, **Bubble** placements, **Enemy** roster, and rules parameters.
_Avoid_: Map, Stage, Board

**Act**:
A themed chapter of three **Levels** in a classic **Run** that shares an underwater reef biome palette, music motif, and mechanics tier.
_Avoid_: World, Chapter, Zone

**Showcase**:
A curated set of three modernized **Levels** designed to highlight modern 3D presentation alongside opt-in **Arena** mechanics (**Currents** and the **Abyssal Kraken**).
_Avoid_: Bonus Mode, Modern Campaign, Remix

**Arena**:
The active playable grid instance of a **Level** during play, bounded by outer walls.
_Avoid_: Map, Field, World, Board

**Run**:
A single continuous play session across one or more **Levels**, from start to victory or game over, driven by one human player or an Agent.
_Avoid_: Session, Match, Game

**Tick**:
One fixed-duration step of the simulation clock, independent of display refresh rate.
_Avoid_: Frame, Update, Turn

**Frame**:
One rendered visual image presented to the display, optionally interpolated between two consecutive **Ticks**.
_Avoid_: Tick, Step

**Intent**:
A player or controller's desired action for a **Tick** (movement direction and push request), independent of the input device or source.
_Avoid_: Keypress, Command, Move

**Sim Event**:
A discrete gameplay occurrence produced during a **Tick** (such as a bounce, crush, detonation, or pickup) that presentation, audio, and telemetry react to.
_Avoid_: Callback, Hook, Signal

**Replay**:
A deterministic recording of a **Run**'s initial **Level**, seed, rules version, and **Tick**-aligned **Intents** that reproduces the exact sequence of simulation states and **Sim Events**.
_Avoid_: Recording, Demo, Trace

**Shot of the Level**:
The best hit of a cleared **Level**, shown again in slow motion from close up before the **Run** goes on.
_Avoid_: Replay, Killcam, Highlight

## Cast & Arena Mechanics

**Pip**:
The player-controlled pufferfish protagonist navigating the **Arena** and pushing **Bubbles**.
_Avoid_: Blinky, Hero, Fish

**Enemy**:
A hostile aquatic creature in the **Arena** (**Drift Urchin**, **Pinch Crab**, **Ink Squid**, or **Volt Jelly**) that must be eliminated to clear a **Level**.
_Avoid_: Mob, Monster, Denizen

**Ink Trap**:
A single-bounce projectile fired by an **Ink Squid** that eliminates **Pip** on contact or traps any **Enemy** inside a breakable bubble on rebound.
_Avoid_: Spit, Trap Shot

**Callout**:
A short cheer for a moment that the rules don't score: a close call, when **Pip** leaves the lane of a **Bubble** or **Ink Trap** just before it passes, and friendly fire, when a rebounding **Ink Trap** catches an **Enemy** (an own goal if it catches the **Ink Squid** that fired it).
_Avoid_: Achievement, Bonus, Toast

**Medal**:
One of three goals of a **Level** that the player keeps once won: Swift (cleared with half of the time left), Safe (no life lost) and Double (two **Enemies** in one push or one blast, whoever pushed). It gives no points, and **Agent Runs** and **Replays** win none.
_Avoid_: Star, Trophy, Achievement

**Level Board**:
The overview of all **Levels** with their **Medals** and best times, where the player starts a **Run** at any **Level** they have reached before.
_Avoid_: Level select, world map

**Daily Reef**:
A **Run** through three new **Levels** that change every day and are the same for everyone. Its best score counts for that day only.
_Avoid_: Daily challenge, seed of the day

**Trick Shot**:
A small puzzle in which all **Enemies** hold still and a fixed number of pushes has to clear the **Level**. A miss starts it again. It gives no **Medals** and no high score.
_Avoid_: Trial, puzzle Level, challenge

**Ghost**:
A see-through **Pip** that swims the fastest clear of a **Level** again, to race against: the player's own, or the **Agent**'s in green. It touches nothing, and a **Replay** never leaves one.
_Avoid_: Shadow, Replay

**Bubble**:
A pushable grid object in the **Arena**—standard, bounce, **Dynamite**, or **Jewel**—that slides in a cardinal line when launched and crushes **Enemies** and **Pip** alike.
_Avoid_: Block, Ice Block, Tile

**Bounce Tier**:
The color- and geometry-coded number of obstacle rebounds a **Bubble** performs before stopping (Clear 0, Blue 1, Purple 2, Gold 3).
_Avoid_: Rebound Level, Bubble Color

**Bank Shot**:
A hit on an **Enemy** after the **Bubble** has rebounded at least once since its push. Every rebound adds the **Enemy**'s base points once more.
_Avoid_: Ricochet kill, trick shot

**Dynamite**:
An explosive **Bubble** (Standard or Super) that detonates on sliding impact or lights a timed fuse when pushed while blocked.
_Avoid_: Bomb, Mine

**Jewel**:
An indestructible special **Bubble** that triggers **Jewel Fusion** when three come to rest orthogonally contiguous.
_Avoid_: Gem, Diamond

**Jewel Fusion**:
The bonus event triggered when three **Jewels** come to rest orthogonally contiguous, consuming them to award points and trap active **Enemies**.
_Avoid_: Gem Match, Diamond Bonus

**Drifter**:
A floating bonus bubble (Invisibility, Freeze, or a **PEARL** letter) that rises from the bottom of the **Arena** across static **Bubbles**.
_Avoid_: Power-up Bubble, Floater

**PEARL**:
The five-letter collectible sequence (`P-E-A-R-L`) gathered via **Drifters** across a **Run** to earn an extra life, bonus points, and a full-**Arena** enemy freeze.
_Avoid_: EXTRA

**Bonus Multiplier**:
A persistent **Run** multiplier (×1 to ×5) earned through multi-kill crushes that scales the **Level** time bonus and resets on life loss.
_Avoid_: Combo Score, Streak

**Current**:
A directional underwater floor stream in an **Arena** that drifts swimmers and deflects perpendicular sliding **Bubbles** without consuming a bounce.
_Avoid_: Conveyor, Flow Tile, Stream

**Abyssal Kraken**:
A three-phase armored reef boss occupying a multi-tile footprint in a **Showcase** **Arena**, vulnerable only to ricocheted **Bubbles** or **Dynamite** blasts.
_Avoid_: Boss, Leviathan, Sea Monster

## Agent Run

**Agent Run**:
A **Run** driven by an LLM controller instead of a human player, steered by prompts under either pause-on-think (**Tactical**) or real-time (**Arcade Live**) pacing, with live human takeover available at any time.
_Avoid_: AI Mode, Bot Play, Autoplay

**Plan**:
A short sequence of grid-aligned actions (move, push, or wait) emitted by an **Agent Run** controller on a single decision and executed **Tick**-by-**Tick** until completed or the **Arena** leaves active play.
_Avoid_: Macro, Command Batch, Trajectory
