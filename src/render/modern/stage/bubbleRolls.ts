import { Euler, Quaternion, Vector3 } from "three";

/** Radius of a Bubble, and the height of its middle above the floor. */
export const BUBBLE_RADIUS = 0.44;
/** Anything farther than this many tiles is a jump, not a roll. */
const JUMP = 2;

interface Roll {
  x: number;
  z: number;
  readonly turn: Quaternion;
}

interface RollingBubble {
  readonly entityId: number;
  readonly x: number;
  readonly z: number;
}

const axis = new Vector3();
const step = new Quaternion();

/** Every pearl starts with its own side up. */
function startRoll({ entityId, x, z }: RollingBubble): Roll {
  const turn = entityId * 2.39996;
  const euler = new Euler(
    Math.sin(turn * 1.7) * 0.7,
    turn,
    Math.cos(turn * 1.3) * 0.7,
  );
  return { x, z, turn: new Quaternion().setFromEuler(euler) };
}

/** Which side of every Bubble is up. It rolls as far as it moves, and stays so at rest. */
export class BubbleRolls {
  private rolls = new Map<number, Roll>();
  private seen = new Map<number, Roll>();

  /** Follow a Bubble to where it is now. Returns its orientation. */
  follow(bubble: RollingBubble, isStill: boolean): Quaternion {
    const { entityId } = bubble;
    const roll =
      this.seen.get(entityId) ?? this.rolls.get(entityId) ?? startRoll(bubble);
    this.seen.set(entityId, roll);
    const dx = bubble.x - roll.x;
    const dz = bubble.z - roll.z;
    const distance = Math.hypot(dx, dz);
    roll.x = bubble.x;
    roll.z = bubble.z;
    if (distance > 1e-5 && distance < JUMP && !isStill) {
      axis.set(dz / distance, 0, -dx / distance);
      step.setFromAxisAngle(axis, distance / BUBBLE_RADIUS);
      roll.turn.premultiply(step).normalize();
    }
    return roll.turn;
  }

  /** Forget the Bubbles that this frame didn't follow. */
  endFrame(): void {
    [this.rolls, this.seen] = [this.seen, this.rolls];
    this.seen.clear();
  }
}
