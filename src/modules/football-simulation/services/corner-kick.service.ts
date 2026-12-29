import type { DecisionPlayer } from "../types/decision.types.js";
import type { Vector2D } from "../types/pitch.types.js";
import { PITCH_DIMENSIONS } from "../constants/pitch.constants.js";

export type CornerDelivery = "NEAR_POST" | "FAR_POST" | "MIXED" | "SHORT";
export type CornerDefence = "ZONAL" | "MAN" | "MIXED";

export interface CornerJob {
  start: Vector2D; // where he waits
  run: Vector2D; // where he goes once the ball is struck
}

export interface CornerPlan {
  attack: Map<string, CornerJob>;
  defend: Map<string, CornerJob>;
  shortOptionId?: string;
}

export interface CornerInput {
  corner: Vector2D;
  attackers: DecisionPlayer[]; // no keeper, no taker
  defenders: DecisionPlayer[]; // no keeper
  delivery: CornerDelivery;
  defence: CornerDefence;
  playersInBox: number;
  counterPlayers: number; // defenders left up the pitch
}

// [metres out from the goal line, metres from centre (+ = corner side)]
type Spot = [number, number];
type Route = [Spot, Spot];

const NEAR: Route = [[10, 6], [4, 3]];
const CENTRE: Route = [[12, -1], [6, 0]];
const FAR: Route = [[13, -8], [5, -4]];
const SPOT: Route = [[15, 2], [10, 1]];
const DEEP_FAR: Route = [[16, -5], [10, -6]];
const SCREEN: Route = [[3, 1], [3, 1]];
const EDGE: Route = [[19, 0], [19, 0]];
const EDGE_NEAR: Route = [[18, 9], [18, 9]];

const ZONES: Spot[] = [[2, 4], [5, 3], [5, 0], [5, -3], [8, 2], [8, -2], [11, 0]];

export class CornerKickService {
  // Must give the same answer every tick while players get into position.
  static plan(input: CornerInput): CornerPlan {
    const at = this.locator(input.corner);
    const job = ([start, run]: Route): CornerJob => ({
      start: at(start),
      run: at(run),
    });
    const attack = new Map<string, CornerJob>();
    const defend = new Map<string, CornerJob>();

    // ---- Attack: best headers go up, including centre backs ----
    const pool = [...input.attackers].sort(byScore(aerial));
    let shortOptionId: string | undefined;

    if (input.delivery === "SHORT") {
      const option = [...pool].sort(byScore(passer))[0];
      if (option) {
        shortOptionId = option.player.id;
        const spot: Spot = [6, PITCH_DIMENSIONS.width / 2 - 9];
        attack.set(option.player.id, job([spot, spot]));
        pool.splice(pool.indexOf(option), 1);
      }
    }

    const inBox = Math.max(0, Math.min(input.playersInBox, pool.length - 2));
    const order =
      input.delivery === "NEAR_POST"
        ? [NEAR, CENTRE, FAR, SPOT, SCREEN, EDGE, DEEP_FAR, EDGE_NEAR]
        : input.delivery === "FAR_POST"
          ? [FAR, CENTRE, NEAR, DEEP_FAR, SPOT, EDGE, SCREEN, EDGE_NEAR]
          : [CENTRE, NEAR, FAR, SPOT, DEEP_FAR, EDGE, SCREEN, EDGE_NEAR];

    const box = pool.slice(0, inBox);
    box.forEach((p, i) => attack.set(p.player.id, job(order[i % order.length]!)));

    // Everyone else guards against the counter.
    pool.slice(inBox).forEach((p, i) => {
      const spot: Spot = [42 + (i % 2) * 8, i % 2 === 0 ? 10 : -10];
      attack.set(p.player.id, job([spot, spot]));
    });

    // ---- Defence ----
    const free = [...input.defenders].sort(byScore(aerial));

    const counters = [...free]
      .sort(byScore((p) => p.player.attributes.pace))
      .slice(0, input.counterPlayers);
    counters.forEach((p, i) => {
      const spot: Spot = [32, i % 2 === 0 ? 8 : -8];
      defend.set(p.player.id, job([spot, spot]));
      free.splice(free.indexOf(p), 1);
    });

    const zoneCount =
      input.defence === "ZONAL" ? ZONES.length : input.defence === "MIXED" ? 3 : 1;
    const markCount = Math.max(0, free.length - zoneCount);

    // Markers stay goal side of the most dangerous attackers.
    const goalSide = (v: Vector2D): Vector2D => ({
      x: v.x + (input.corner.x > PITCH_DIMENSIONS.length / 2 ? 1.2 : -1.2),
      y: v.y,
    });
    for (const target of box.slice(0, markCount)) {
      const marker = free.shift();
      if (!marker) break;
      const theirs = attack.get(target.player.id)!;
      defend.set(marker.player.id, {
        start: goalSide(theirs.start),
        run: goalSide(theirs.run),
      });
    }

    free.forEach((p, i) => {
      const spot: Spot = ZONES[i] ?? [17, (i % 2 === 0 ? 1 : -1) * 5];
      defend.set(p.player.id, job([spot, spot]));
    });

    return {
      attack,
      defend,
      ...(shortOptionId !== undefined && { shortOptionId }),
    };
  }

  // Where the delivery is aimed. roll is 0..1.
  static chooseTarget(
    delivery: CornerDelivery,
    corner: Vector2D,
    roll: number,
  ): Vector2D {
    const at = this.locator(corner);
    const [near, centre, far, spot] = [NEAR, CENTRE, FAR, SPOT].map((r) => r[1]);

    if (delivery === "NEAR_POST") return at(roll < 0.75 ? near! : centre!);
    if (delivery === "FAR_POST") return at(roll < 0.75 ? far! : centre!);

    if (roll < 0.3) return at(near!);
    if (roll < 0.55) return at(centre!);
    if (roll < 0.8) return at(far!);
    return at(spot!);
  }

  private static locator(corner: Vector2D): (spot: Spot) => Vector2D {
    const inward = corner.x > PITCH_DIMENSIONS.length / 2 ? -1 : 1;
    const side = corner.y < PITCH_DIMENSIONS.width / 2 ? -1 : 1;

    return ([depth, lateral]) => ({
      x: corner.x + inward * depth,
      y: PITCH_DIMENSIONS.width / 2 + side * lateral,
    });
  }
}

function aerial({ player }: DecisionPlayer): number {
  const a = player.attributes;
  return a.heading * 0.6 + a.strength * 0.25 + a.anticipation * 0.15;
}

function passer({ player }: DecisionPlayer): number {
  return player.attributes.passing + player.attributes.vision;
}

// Highest first; ties broken by id so the order never changes.
function byScore(score: (p: DecisionPlayer) => number) {
  return (a: DecisionPlayer, b: DecisionPlayer) =>
    score(b) - score(a) || a.player.id.localeCompare(b.player.id);
}