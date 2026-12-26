import type {
  BallCall,
  DecisionCandidate,
  DecisionContext,
  DecisionPlayer,
} from "../types/decision.types.js";
import type { PlayingDirection } from "../types/match.types.js";
import type { Vector2D } from "../types/pitch.types.js";
import { OffsideService } from "./offside.service.js";
import { PitchService } from "./pitch.service.js";
import { calculatePressure } from "../utils/pressure.utils.js";

export interface TempoView {
  carrier: DecisionPlayer;
  teammates: DecisionPlayer[]; // whole team, dictator and carrier included
  opponents: DecisionPlayer[];
  direction: PlayingDirection;
  furthestX?: number; // he won't go beyond this towards the opponent's goal
}

// Ticks are 0.05 s.
const CALL_TICKS = 50;
const COOLDOWN_TICKS = 300;
const LANE_CLEARANCE = 2.5;
const MARKED_RADIUS = 4;
const ORBIT_RADIUS = 12;
const ATTACKERS = ["ST", "LW", "RW", "LAM", "RAM", "AM"];

export class DictateTempoService {
  static readonly CALL_HOLD_TICKS = 20;
  readonly stats = { calls: 0, received: 0, forwardPasses: 0 };

  private readonly calls = new Map<string, BallCall>();
  private readonly readyAt = new Map<string, number>();
  // The dictator's spell on the ball after receiving a called pass.
  private readonly turns = new Map<string, { playerId: string; until: number }>();

  getCall(teamKey: string, tick: number, carrierId: string): BallCall | undefined {
    const call = this.calls.get(teamKey);
    if (!call) return undefined;

    // The caller got the ball: start his turn (3 s).
    if (carrierId === call.callerId && tick < call.expiresAt + 40) {
      this.calls.delete(teamKey);
      this.turns.set(teamKey, { playerId: carrierId, until: tick + 60 });
      this.stats.received++;
      return undefined;
    }

    if (tick >= call.expiresAt || call.carrierId !== carrierId) {
      this.calls.delete(teamKey);
      return undefined;
    }
    return call;
  }

  isDictating(teamKey: string, tick: number, playerId: string): boolean {
    const turn = this.turns.get(teamKey);
    return turn?.playerId === playerId && tick < turn.until;
  }

  // Wait and move until a forward lane opens, then take it.
  static getTurnBonus(
    context: DecisionContext,
    candidate: DecisionCandidate,
  ): number {
    if (!context.dictating) return 0;

    const me = context.player.state.position;
    const sign = context.attackingDirection === "LEFT_TO_RIGHT" ? 1 : -1;
    const line = OffsideService.perceivedBy(context.player, context.opponents);

    const onside = (from: Vector2D, mate: DecisionPlayer) =>
      !OffsideService.isOffsidePosition(
        mate.state.position,
        from,
        context.attackingDirection,
        line,
      );
    const isOutlet = (from: Vector2D, mate: DecisionPlayer) => {
      const target = mate.state.position;
      const distance = PitchService.getDistance(from, target);
      if (!ATTACKERS.includes(mate.player.position)) return false;
      if ((target.x - from.x) * sign <= 5 || distance > 60) return false;
      if (!onside(from, mate)) return false;

      // A long ball flies over the lane, so only the landing space matters.
      return distance > 35
        ? context.opponents.every(
            (o) =>
              PitchService.getDistance(o.state.position, target) >=
              MARKED_RADIUS,
          )
        : isLaneOpen(from, target, context.opponents);
    };
    const opensFrom = (from: Vector2D) =>
      context.teammates.some((mate) => isOutlet(from, mate));

    if (["PASS", "THROUGH_BALL", "LONG_BALL"].includes(candidate.action)) {
      const mate = context.teammates.find(
        (t) => t.player.id === candidate.targetPlayerId,
      );
      if (mate && isOutlet(me, mate)) {
        return candidate.action === "LONG_BALL" ? 25 : 35;
      }
      // Under pressure he may still play safe.
      return calculatePressure(me, context.opponents) >= 0.5 ? 0 : -25;
    }
    if (candidate.action === "DRIBBLE" && candidate.targetPosition) {
      // Only move to find a lane if he doesn't already have one.
      return !opensFrom(me) && opensFrom(candidate.targetPosition) ? 20 : 0;
    }
    if (candidate.action === "CROSS" && candidate.targetPosition) {
      const zone = candidate.targetPosition;
      return context.teammates.some(
        (mate) =>
          ATTACKERS.includes(mate.player.position) &&
          PitchService.getDistance(mate.state.position, zone) <= 6 &&
          onside(me, mate),
      )
        ? 25
        : 0;
    }
    if (candidate.action === "HOLD_BALL") return opensFrom(me) ? 0 : 10;
    return 0;
  }

  isReady(teamKey: string, playerId: string, tick: number): boolean {
    return tick >= (this.readyAt.get(`${teamKey}:${playerId}`) ?? 0);
  }

  // Never call while an attacker (or the keeper) has the ball.
  static canDictateFrom(carrier: DecisionPlayer): boolean {
    const position = carrier.player.position;
    return position !== "GK" && !ATTACKERS.includes(position);
  }

  // Stay if the current spot works, otherwise circle the carrier.
  findSpot(dictator: DecisionPlayer, view: TempoView): Vector2D {
    const centre = view.carrier.state.position;
    const me = dictator.state.position;
    if (this.canCallFrom(me, dictator, view)) return { ...me };

    const current = Math.atan2(me.y - centre.y, me.x - centre.x);
    const pointAt = (step: number) => {
      const angle = current + (step * Math.PI) / 6;
      const sign = view.direction === "LEFT_TO_RIGHT" ? 1 : -1;
      let x = centre.x + Math.cos(angle) * ORBIT_RADIUS;
      if (view.furthestX !== undefined && (x - view.furthestX) * sign > 0) {
        x = view.furthestX;
      }
      return PitchService.clampPosition({
        x,
        y: centre.y + Math.sin(angle) * ORBIT_RADIUS,
      });
    };

    for (const step of [0, 1, -1, 2, -2, 3, -3]) {
      const point = pointAt(step);
      if (this.canCallFrom(point, dictator, view)) return point;
    }
    return pointAt(1); // nothing open yet: keep circling
  }

  // Returns true when a new call starts.
  tryCall(
    teamKey: string,
    tick: number,
    dictator: DecisionPlayer,
    view: TempoView,
  ): boolean {
    const carrierId = view.carrier.player.id;
    if (carrierId === dictator.player.id) return false;
    if (!DictateTempoService.canDictateFrom(view.carrier)) return false;
    if (this.getCall(teamKey, tick, carrierId)) return false;
    if (!this.isReady(teamKey, dictator.player.id, tick)) return false;
    if (!this.canCallFrom(dictator.state.position, dictator, view)) return false;

    this.calls.set(teamKey, {
      callerId: dictator.player.id,
      carrierId,
      expiresAt: tick + CALL_TICKS,
    });
    const { vision, decisions } = dictator.player.attributes;
    const cooldown = Math.round(
      COOLDOWN_TICKS * (1.5 - (vision + decisions) / 40),
    );
    this.readyAt.set(`${teamKey}:${dictator.player.id}`, tick + cooldown);
    this.stats.calls++;
    return true;
  }

  // A nudge, not an order: a much better option can still win.
  static getPassBonus(
    context: DecisionContext,
    call: BallCall | undefined,
    candidate: DecisionCandidate,
  ): number {
    if (!call || candidate.targetPlayerId !== call.callerId) return 0;
    if (!["PASS", "THROUGH_BALL", "LONG_BALL"].includes(candidate.action)) return 0;
    if (!candidate.targetPosition) return 0;

    const laneOpen = isLaneOpen(
      context.player.state.position,
      candidate.targetPosition,
      context.opponents,
    );
    if (!laneOpen) return 0;

    // 14..34 for teamwork 0..20
    return 14 + context.player.player.attributes.teamwork;
  }

  private canCallFrom(
    point: Vector2D,
    dictator: DecisionPlayer,
    view: TempoView,
  ): boolean {
    if (view.furthestX !== undefined) {
      const sign = view.direction === "LEFT_TO_RIGHT" ? 1 : -1;
      if ((point.x - view.furthestX) * sign > 0.5) return false;
    }

    const ball = view.carrier.state.position;
    const distance = PitchService.getDistance(ball, point);
    if (distance < 6 || distance > 28) return false;
    if (!isLaneOpen(ball, point, view.opponents)) return false;

    const marked = view.opponents.some(
      (o) => PitchService.getDistance(o.state.position, point) < MARKED_RADIUS,
    );
    if (marked) return false;

    // From here, is there a clean onside pass to a forward player?
    const sign = view.direction === "LEFT_TO_RIGHT" ? 1 : -1;
    return view.teammates.some((mate) => {
      const id = mate.player.id;
      if (id === dictator.player.id || id === view.carrier.player.id) return false;
      if (!ATTACKERS.includes(mate.player.position)) return false;

      const target = mate.state.position;
      return (
        (target.x - point.x) * sign > 5 &&
        PitchService.getDistance(point, target) <= 35 &&
        !OffsideService.isOffsidePosition(target, point, view.direction, view.opponents) &&
        isLaneOpen(point, target, view.opponents)
      );
    });
  }
}

function isLaneOpen(
  from: Vector2D,
  to: Vector2D,
  opponents: DecisionPlayer[],
): boolean {
  return opponents.every(
    (o) =>
      PitchService.getDistanceFromSegment(o.state.position, from, to) >=
      LANE_CLEARANCE,
  );
}