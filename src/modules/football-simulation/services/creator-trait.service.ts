import type {
  DecisionCandidate,
  DecisionContext,
  DecisionPlayer,
} from "../types/decision.types.js";
import { OffsideService } from "./offside.service.js";
import { PitchService } from "./pitch.service.js";
import { PlayerTraitService } from "./player-traits.service.js";
import { TacticsService } from "./tactics.service.js";

const CREATE_FROM_PROGRESS = 0.55; // ball just past halfway or higher
const DANGER_DISTANCE = 22; // metres from goal
const LANE_CLEARANCE = 1.8; // tighter than usual: he takes risks

export class CreatorTraitService {
  // 0 when the candidate doesn't create a chance.
  static getBonus(
    context: DecisionContext,
    candidate: DecisionCandidate,
  ): number {
    const { player } = context.player;
    if (!PlayerTraitService.hasTrait(player.traits, "CREATOR")) return 0;
    if (context.ball.possessionPlayerId !== player.id) return 0;

    const progress = TacticsService.ballProgress(
      context.ball.position,
      context.attackingDirection,
    );
    if (progress < CREATE_FROM_PROGRESS) return 0;

    const me = context.player.state.position;
    const line = OffsideService.perceivedBy(context.player, context.opponents);
    const onside = (mate: DecisionPlayer) =>
      !OffsideService.isOffsidePosition(
        mate.state.position,
        me,
        context.attackingDirection,
        line,
        OffsideService.passerTolerance(context.player),
      );
    const inDanger = (mate: DecisionPlayer) =>
      PitchService.getDistance(mate.state.position, context.goalPosition) <=
      DANGER_DISTANCE;

    // 1..20 vision gives 1.2..24 points.
    const bonus = player.attributes.vision * 0.8;

    if (candidate.action === "CROSS" && candidate.targetPosition) {
      const zone = candidate.targetPosition;
      const waiting = context.teammates.some(
        (mate) =>
          PitchService.getDistance(mate.state.position, zone) <= 6 &&
          onside(mate),
      );
      return waiting ? bonus : 0;
    }

    if (!["PASS", "THROUGH_BALL", "LONG_BALL"].includes(candidate.action)) {
      return 0;
    }

    const mate = context.teammates.find(
      (t) => t.player.id === candidate.targetPlayerId,
    );
    if (!mate || !onside(mate)) return 0;

    const sign = context.attackingDirection === "LEFT_TO_RIGHT" ? 1 : -1;
    const running = mate.state.velocity.x * sign > 2;
    const throughRun = candidate.action === "THROUGH_BALL" && running;
    if (!inDanger(mate) && !throughRun) return 0;

    // A long ball flies over the lane.
    const blocked =
      candidate.action !== "LONG_BALL" &&
      context.opponents.some(
        (o) =>
          PitchService.getDistanceFromSegment(
            o.state.position,
            me,
            mate.state.position,
          ) < LANE_CLEARANCE,
      );
    if (blocked) return 0;

    return bonus + (throughRun ? 8 : 0);
  }
}