import type {
  DecisionCandidate,
  DecisionContext,
} from "../types/decision.types.js";
import { OffsideService } from "./offside.service.js";
import { PitchService } from "./pitch.service.js";

export class CrossEvaluationService {
  private static readonly ATTACKER_RADIUS = 6;
  private static readonly DEFENDER_RADIUS = 4;
  private static readonly KEEPER_RADIUS = 5;

  private static readonly ATTACKER_VALUE = 12;
  private static readonly DEFENDER_COST = 8;
  private static readonly KEEPER_COST = 10;
  private static readonly EMPTY_ZONE_COST = 20;

  evaluate(
    context: DecisionContext,
    candidate: DecisionCandidate,
    offsideExempt = false,
  ): number {
    if (candidate.action !== "CROSS" || !candidate.targetPosition) {
      return 0;
    }

    const zone = candidate.targetPosition;
    let attackers = 0;
    let defenders = 0;
    let keeper = 0;
    const perceivedOpponents = OffsideService.perceivedBy(
      context.player,
      context.opponents,
    );

    for (const teammate of context.teammates) {
      if (teammate.player.position === "GK") continue;
      if (
        !offsideExempt &&
        OffsideService.isOffsidePosition(
          teammate.state.position,
          context.ball.position,
          context.attackingDirection,
          perceivedOpponents,
          OffsideService.passerTolerance(context.player),
        )
      ) {
        continue;
      }

      const distance = PitchService.getDistance(teammate.state.position, zone);
      if (distance <= CrossEvaluationService.ATTACKER_RADIUS) {
        attackers += 1 - distance / CrossEvaluationService.ATTACKER_RADIUS;
      }
    }

    for (const opponent of context.opponents) {
      const distance = PitchService.getDistance(opponent.state.position, zone);
      if (opponent.player.position === "GK") {
        if (distance <= CrossEvaluationService.KEEPER_RADIUS) keeper = 1;
        continue;
      }

      if (distance <= CrossEvaluationService.DEFENDER_RADIUS) {
        defenders += 1 - distance / CrossEvaluationService.DEFENDER_RADIUS;
      }
    }

    return (
      attackers * CrossEvaluationService.ATTACKER_VALUE -
      defenders * CrossEvaluationService.DEFENDER_COST -
      keeper * CrossEvaluationService.KEEPER_COST -
      (attackers === 0 ? CrossEvaluationService.EMPTY_ZONE_COST : 0)
    );
  }
}
