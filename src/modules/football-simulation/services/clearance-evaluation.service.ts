import type {
  DecisionCandidate,
  DecisionContext,
} from "../types/decision.types.js";
import { PITCH_DIMENSIONS } from "../constants/pitch.constants.js";
import { calculatePressure } from "../utils/pressure.utils.js";
import { PitchService } from "./pitch.service.js";

export class ClearanceEvaluationService {
  private static readonly ZONE = 0.3;

  evaluate(
    context: DecisionContext,
    candidate: DecisionCandidate,
  ): number {
    if (candidate.action !== "CLEAR") return 0;

    const from = context.player.state.position;
    const ownGoal = {
      x: PITCH_DIMENSIONS.length - context.goalPosition.x,
      y: PITCH_DIMENSIONS.width / 2,
    };
    const zone = PITCH_DIMENSIONS.length * ClearanceEvaluationService.ZONE;
    const toGoal = PitchService.getDistance(from, ownGoal);
    if (toGoal > zone) return -100;

    const danger = 1 - toGoal / zone;
    const pressure = calculatePressure(from, context.opponents);
    const safeOutlets = context.teammates.filter(
      ({ player, state }) =>
        player.position !== "GK" &&
        PitchService.getDistance(from, state.position) < 30 &&
        context.opponents.every(
          (opponent) =>
            PitchService.getDistance(
              opponent.state.position,
              state.position,
            ) > 5,
        ),
    ).length;

    // Don't clear when there's time on the ball, unless right by goal.
    if (pressure < 0.25 && toGoal > 12) return -100;

    let score = -8 + danger * 30 + pressure * 35;
    if (toGoal < 14) score += 10;
    if (safeOutlets === 0) score += 10;

    const attributes = context.player.player.attributes;
    score +=
      attributes.heading * 0.1 +
      attributes.strength * 0.1 +
      attributes.composure * 0.05 -
      3;

    return score;
  }
}