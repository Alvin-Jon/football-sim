import type {
  DecisionAction,
  DecisionCandidate,
  DecisionContext,
} from "../types/decision.types.js";

import { PITCH_DIMENSIONS } from "../constants/pitch.constants.js";
import { PitchService } from "./pitch.service.js";

export class DefensiveEvaluationService {
  private static readonly BLOCK_BASE = 60;
  private static readonly COVER_BASE = 38;
  private static readonly COVER_DANGER_ZONE = 0.22;

  evaluate(
    context: DecisionContext,
    candidate: DecisionCandidate,
  ): number {
    switch (candidate.action) {
      case "PRESS":
        return this.evaluatePress(context, candidate);

      case "MARK":
        return this.evaluateMark(context, candidate);

      case "INTERCEPT":
        return this.evaluateIntercept(context, candidate);

      case "TACKLE":
        return this.evaluateTackle(context, candidate, false);

      case "HARD_TACKLE":
        return this.evaluateTackle(context, candidate, true);

      case "TRACK_BACK":
        return this.evaluateTrackBack(context, candidate);

      case "BLOCK_SHOT":
        return this.evaluateBlockShot(context, candidate);

      case "COVER_GOAL":
        return this.evaluateCoverGoal(context, candidate);

      default:
        return 0;
    }
  }

  private evaluateBlockShot(
    context: DecisionContext,
    candidate: DecisionCandidate,
  ): number {
    const opportunity = context.blockOpportunity;

    if (!opportunity) return -100;

    const attributes = context.player.player.attributes;

    let score = DefensiveEvaluationService.BLOCK_BASE;

    score += opportunity.chance * 40;

    score += Math.min(1, opportunity.margin / 0.3) * 10;

    score += attributes.anticipation * 0.3;
    score += attributes.positioning * 0.2;
    score += attributes.agility * 0.1;

    const gap = PitchService.getDistance(
      context.player.state.position,
      candidate.targetPosition ?? opportunity.point,
    );

    if (gap > 4) score -= 10;

    return score;
  }

  private evaluateCoverGoal(
    context: DecisionContext,
    candidate: DecisionCandidate,
  ): number {
    const carrier = this.getBallCarrier(context);

    if (!carrier || !candidate.targetPosition) return -100;

    const length = PITCH_DIMENSIONS.length;

    const ownGoal = {
      x: length - context.goalPosition.x,
      y: PITCH_DIMENSIONS.width / 2,
    };

    const carrierToGoal = PitchService.getDistance(
      carrier.state.position,
      ownGoal,
    );
    const zone = DefensiveEvaluationService.COVER_DANGER_ZONE * length;

    let score = DefensiveEvaluationService.COVER_BASE;

    score += Math.max(0, Math.min(1, (zone - carrierToGoal) / zone)) * 25;

    const attributes = context.player.player.attributes;

    score += attributes.positioning * 0.4;
    score += attributes.teamwork * 0.2;
    score += attributes.anticipation * 0.2;

    const gap = PitchService.getDistance(
      context.player.state.position,
      candidate.targetPosition,
    );

    score -= Math.min(25, Math.max(0, gap - 6) * 1.2);

    return score;
  }

 
  private evaluatePress(
    context: DecisionContext,
    candidate: DecisionCandidate,
  ): number {
    const carrier = this.getBallCarrier(context);

    if (!carrier || !candidate.targetPosition) {
      return -100;
    }

    const distance = PitchService.getDistance(
      context.player.state.position,
      carrier.state.position,
    );

    let score = 0;

    // Distance to the ball carrier.
    if (distance <= 3) score += 15;
    else if (distance <= 7) score += 12;
    else if (distance <= 12) score += 7;
    else if (distance <= 20) score += 2;
    else score -= 8;

    // Aggression encourages pressing.
    score += context.player.player.attributes.aggression * 0.4;

    // Anticipation helps players identify pressing opportunities.
    score += context.player.player.attributes.anticipation * 0.3;

    // Teamwork encourages coordinated pressing.
    score += context.player.player.attributes.teamwork * 0.3;

    // Avoid everyone pressing the same opponent.
    const teammatesPressing = this.countTeammatesNearOpponent(
      carrier.state.position,
      context,
      5,
    );

    if (teammatesPressing >= 2) {
      score -= 12;
    } else if (teammatesPressing === 1) {
      score -= 4;
    }

    score += context.tactics.pressBonus;

    return score;
  }

  // --------------------------------------------------
  // MARKING
  // --------------------------------------------------

  private evaluateMark(
    context: DecisionContext,
    candidate: DecisionCandidate,
  ): number {
    if (!candidate.targetPlayerId) {
      return -100;
    }

    const opponent = context.opponents.find(
      (item) =>
        item.player.id === candidate.targetPlayerId,
    );

    if (!opponent) {
      return -100;
    }

    const distance = PitchService.getDistance(
      context.player.state.position,
      opponent.state.position,
    );

    let score = 0;

    if (distance <= 3) score += 12;
    else if (distance <= 6) score += 10;
    else if (distance <= 10) score += 6;
    else if (distance <= 15) score += 2;
    else score -= 5;

    score += context.player.player.attributes.positioning * 0.5;

    score += context.player.player.attributes.anticipation * 0.3;

    score += context.player.player.attributes.teamwork * 0.2;

    const ownGoalX =
      PITCH_DIMENSIONS.length - context.goalPosition.x;
    if (Math.abs(opponent.state.position.x - ownGoalX) < 30) {
      score += 10;
    }

    // Avoid unnecessarily marking an opponent already covered.
    const teammatesNearOpponent = this.countTeammatesNearOpponent(
      opponent.state.position,
      context,
      4,
    );

    if (teammatesNearOpponent > 0) {
      score -= 5 * teammatesNearOpponent;
    }

    return score;
  }

  // --------------------------------------------------
  // INTERCEPTION
  // --------------------------------------------------

  private evaluateIntercept(
    context: DecisionContext,
    candidate: DecisionCandidate,
  ): number {
    if (!candidate.targetPosition) {
      return -100;
    }

    const distance = PitchService.getDistance(
      context.player.state.position,
      candidate.targetPosition,
    );

    let score = 0;

    if (distance <= 3) score += 15;
    else if (distance <= 7) score += 12;
    else if (distance <= 12) score += 7;
    else if (distance <= 20) score += 2;
    else score -= 10;

    score += context.player.player.attributes.anticipation * 0.5;

    score += context.player.player.attributes.positioning * 0.3;

    score += context.player.player.attributes.decisions * 0.2;

    return score;
  }

  // --------------------------------------------------
  // TACKLING
  // --------------------------------------------------

  private evaluateTackle(
    context: DecisionContext,
    candidate: DecisionCandidate,
    isHardTackle: boolean,
  ): number {
    const carrier = this.getBallCarrier(context);

    if (!carrier) {
      return -100;
    }

    const distance = PitchService.getDistance(
      context.player.state.position,
      carrier.state.position,
    );

    // Tackles should only be considered when the player
    // is sufficiently close to the ball carrier.
    if (distance > 3) {
      return -100;
    }

    const attributes = context.player.player.attributes;

    let score = 0; // we should keep adjusting this

    score += attributes.tackling * 0.5;
    score += attributes.anticipation * 0.3;
    score += attributes.decisions * 0.2;

    // Prefer tackling opportunities where the opponent
    // is close enough to challenge.
    if (distance <= 1.5) score += 15;
    else if (distance <= 2.5) score += 10;
    else score += 5;

    if (isHardTackle) {
      score += attributes.aggression * 0.4;
      score += attributes.strength * 0.2;

      // Hard tackles carry an additional risk.
      score -= 12;

      // Poor decisions and anticipation increase the risk.
      if (attributes.decisions < 8) {
        score -= 8;
      }

      if (attributes.anticipation < 8) {
        score -= 8;
      }
    }

    // A teammate already challenging the carrier reduces
    // the need for another player to dive into the challenge.
    const teammatesChallenging =
      this.countTeammatesNearOpponent(
        carrier.state.position,
        context,
        2,
      );

    if (teammatesChallenging > 0) {
      score -= 10;
    }

    score += context.tactics.pressBonus * 0.5;

    return score;
  }

  // --------------------------------------------------
  // DEFENSIVE RECOVERY
  // --------------------------------------------------

  private evaluateTrackBack(
    context: DecisionContext,
    candidate: DecisionCandidate,
  ): number {
    if (!candidate.targetPosition) {
      return -100;
    }

    const playerPosition = context.player.state.position;

    const distance = PitchService.getDistance(
      playerPosition,
      candidate.targetPosition,
    );

    let score = 5;

    score += context.player.player.attributes.positioning * 0.4;

    score += context.player.player.attributes.teamwork * 0.3;

    score += context.player.player.attributes.decisions * 0.3;

    score += 20 * Math.min(1, Math.max(0, distance - 4) / 10);

    return score;
  }

  // --------------------------------------------------
  // HELPERS
  // --------------------------------------------------

  private getBallCarrier(
    context: DecisionContext,
  ) {
    if (!context.ball.possessionPlayerId) {
      return undefined;
    }

    return context.opponents.find(
      (opponent) =>
        opponent.player.id === context.ball.possessionPlayerId,
    );
  }

  private countTeammatesNearOpponent(
    opponentPosition: { x: number; y: number },
    context: DecisionContext,
    radius: number,
  ): number {
    let count = 0;

    for (const teammate of context.teammates) {
      if (
        teammate.player.id === context.player.player.id
      ) {
        continue;
      }

      const distance = PitchService.getDistance(
        teammate.state.position,
        opponentPosition,
      );

      if (distance <= radius) {
        count++;
      }
    }

    return count;
  }
}