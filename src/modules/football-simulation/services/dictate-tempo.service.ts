import type {
  DecisionCandidate,
  DecisionContext,
  DecisionPlayer,
} from "../types/decision.types.js";
import type { PlayingDirection } from "../types/match.types.js";
import type { Vector2D } from "../types/pitch.types.js";
import { OffsideService } from "./offside.service.js";
import { PitchService } from "./pitch.service.js";

export interface BallCall {
  callerId: string;
  carrierId: string;
  expiresAt: number;
}

export interface TempoView {
  carrier: DecisionPlayer;
  teammates: DecisionPlayer[]; // whole team, dictator and carrier included
  opponents: DecisionPlayer[];
  direction: PlayingDirection;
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

  private readonly calls = new Map<string, BallCall>();
  private readonly readyAt = new Map<string, number>();

  getCall(teamKey: string, tick: number, carrierId: string): BallCall | undefined {
    const call = this.calls.get(teamKey);
    if (!call) return undefined;

    if (tick >= call.expiresAt || call.carrierId !== carrierId) {
      this.calls.delete(teamKey);
      return undefined;
    }
    return call;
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
      return PitchService.clampPosition({
        x: centre.x + Math.cos(angle) * ORBIT_RADIUS,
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
    this.readyAt.set(`${teamKey}:${dictator.player.id}`, tick + COOLDOWN_TICKS);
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