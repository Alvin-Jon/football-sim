import type { DecisionPlayer } from "../types/decision.types.js";
import type { Vector2D } from "../types/pitch.types.js";
import { PITCH_DIMENSIONS } from "../constants/pitch.constants.js";
import { calculatePressure } from "../utils/pressure.utils.js";

interface Trap {
  lineDepth: number; // metres from own goal line
  expiresAt: number;
  followers: Set<string>;
}

export interface TrapView {
  trapper: DecisionPlayer;
  teammates: DecisionPlayer[]; // whole defending team, trapper included
  attackers: DecisionPlayer[];
  ball: Vector2D;
  ownGoalX: number;
}

const LINE = ["CB", "LB", "RB"];
const TRAP_TICKS = 30;
const COOLDOWN_TICKS = 200;

export class OffsideTrapService {
  private readonly traps = new Map<string, Trap>();
  private readonly readyAt = new Map<string, number>();
  // Keyed by the DEFENDING team: when the opposing carrier can release.
  private readonly passIntents = new Map<string, { tick: number; releaseAt: number }>();

  constructor(private readonly random: () => number) {}

  notePassIntent(teamKey: string, tick: number, releaseAt: number): void {
    this.passIntents.set(teamKey, { tick, releaseAt });
  }

  // Must fire BEFORE the ball is played: offside is judged at release.
  tryTrigger(teamKey: string, tick: number, view: TrapView): boolean {
    if (tick < (this.readyAt.get(teamKey) ?? 0)) return false;

    const intent = this.passIntents.get(teamKey);
    if (!intent || tick - intent.tick > 1) return false;

    const attributes = view.trapper.player.attributes;
    // Better anticipation means an earlier read: 8..20 ticks.
    const lead = 8 + attributes.anticipation * 0.6;
    if (intent.releaseAt - tick > lead) return false;

    const depth = (p: Vector2D) => Math.abs(p.x - view.ownGoalX);
    const line = view.teammates.filter(
      (t) => LINE.includes(t.player.position) || t.player.id === view.trapper.player.id,
    );
    const lineDepth = Math.min(...line.map((t) => depth(t.state.position)));
    const ballDepth = depth(view.ball);

    // Not in our own box, and there must be room behind the ball.
    if (lineDepth < 16 || ballDepth - lineDepth < 8) return false;
    // A free carrier can just chip or run through the trap.
    if (calculatePressure(view.ball, view.teammates) < 0.2) return false;
    // Only worth it if someone is playing on the shoulder.
    const runner = view.attackers.some((a) => {
      const d = depth(a.state.position);
      return d >= lineDepth - 0.5 && d <= lineDepth + 4;
    });
    if (!runner) return false;

    const newDepth = Math.min(
      lineDepth + 5,
      ballDepth,
      PITCH_DIMENSIONS.length / 2,
    );
    // A deeper midfielder left behind would play everyone onside.
    const straggler = view.teammates.some(
      (t) =>
        t.player.position !== "GK" &&
        !line.includes(t) &&
        depth(t.state.position) < newDepth,
    );
    if (straggler) return false;

    // Poor teamwork means a defender misses the cue and breaks the trap.
    const followers = new Set(
      line
        .filter(
          (t) =>
            t.player.id === view.trapper.player.id ||
            this.random() < 0.65 + t.player.attributes.teamwork * 0.0175,
        )
        .map((t) => t.player.id),
    );

    this.traps.set(teamKey, {
      lineDepth: newDepth,
      expiresAt: tick + TRAP_TICKS,
      followers,
    });
    this.readyAt.set(teamKey, tick + COOLDOWN_TICKS);
    return true;
  }

  getStepTarget(
    teamKey: string,
    tick: number,
    player: DecisionPlayer,
    ownGoalX: number,
  ): Vector2D | undefined {
    const trap = this.traps.get(teamKey);
    if (!trap || tick >= trap.expiresAt) return undefined;
    if (!trap.followers.has(player.player.id)) return undefined;

    const sign = ownGoalX === 0 ? 1 : -1;
    return {
      x: ownGoalX + sign * trap.lineDepth,
      y: player.state.position.y,
    };
  }
}