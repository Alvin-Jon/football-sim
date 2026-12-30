import type {
  GoalkeeperContext,
  GoalkeeperDecision,
} from "../types/goalkeeper.types.js";
import type { Vector2D } from "../types/pitch.types.js";

import { GOALKEEPER_CONSTANTS } from "../constants/goalkeeper.constants.js";
import {
  DIVE_CONSTANTS,
  RUSH_POSITIONING,
  getDiveSpeed,
} from "../constants/goalkeeper-dive.constants.js";
import { BALL_CONSTANTS } from "../constants/ball.constants.js";
import { GoalkeeperPositioningService } from "./goalkeeper-positioning.service.js";
import { GoalkeeperPredictionService } from "./goalkeeper-prediction.service.js";

import { PitchService } from "./pitch.service.js";

export class GoalkeeperDecisionService {
  constructor(
    private readonly positioningService: GoalkeeperPositioningService,
    private readonly predictionService: GoalkeeperPredictionService,
  ) {}

  decide(context: GoalkeeperContext): GoalkeeperDecision {
    const { goalkeeper, ball } = context;

    const reasoning: string[] = [];

    const baseDecision = (
      action: GoalkeeperDecision["action"],
      extra: Partial<GoalkeeperDecision> = {},
    ): GoalkeeperDecision => ({
      goalkeeperId: goalkeeper.playerId,
      action,
      reasoning,
      evaluatedAtTick: context.tick,
      ...extra,
    });

    // The goalkeeper already has possession.
    if (ball.possessionPlayerId === goalkeeper.playerId) {
      reasoning.push("Goalkeeper already has possession.");

      return baseDecision("DISTRIBUTE");
    }

    // A teammate has possession.
    if (ball.possessionTeamId !== null &&
        ball.possessionPlayerId !== null &&
        context.teammates.some(
          (player) => player.playerId === ball.possessionPlayerId,
        )) {
      const targetPosition = this.positioningService.getOptimalPosition(
        ball.position,
        context.goalPosition,
        context.attackingDirection,
      );

      reasoning.push("Teammate has possession.");

      return baseDecision("ADJUST_POSITION", {
        targetPosition,
      });
    }

    // Predict an incoming shot.
    const predictedShot = this.predictionService.predictShot(context, ball);

    if (predictedShot?.isOnTarget) {
      reasoning.push("Ball trajectory is heading towards goal.");

      // Where along the ball's path can he meet it? Not only where it will
      // cross the goal line: a keeper who has come out can meet it earlier.
      const intercept = this.predictionService.findInterceptPoint(
        context,
        ball,
        getDiveSpeed(goalkeeper.attributes.reflexes, goalkeeper.stamina),
        DIVE_CONSTANTS.MAX_DIVE_DISTANCE +
          GOALKEEPER_CONSTANTS.SAVE_REACH_RADIUS,
        predictedShot.timeToGoal,
      );

      const saveTarget = intercept?.position ?? predictedShot.crossingPosition;

      const distance = PitchService.getDistance(
        goalkeeper.position,
        saveTarget,
      );

      if (distance > GOALKEEPER_CONSTANTS.SAVE_REACH_RADIUS) {
        return baseDecision("DIVE", {
          targetPosition: saveTarget,
        });
      }

      const saveType =
        goalkeeper.attributes.handling >= 14 &&
        Math.hypot(ball.velocity.x, ball.velocity.y) <=
          GOALKEEPER_CONSTANTS.CATCH_MAX_BALL_SPEED
          ? "CATCH"
          : "PARRY";

      return baseDecision(saveType, {
        saveType,
        targetPosition: saveTarget,
      });
    }

    // Rush out only at an attacker who has the ball and is bearing down on
    // goal. Previously ANY attacker near the box triggered a rush, which
    // dragged the keeper away from his goal.
    const carrier = context.opponents.find(
      (opponent) => opponent.playerId === ball.possessionPlayerId,
    );

    if (carrier) {
      const distance = PitchService.getDistance(
        goalkeeper.position,
        carrier.position,
      );

      const distanceToGoal = PitchService.getDistance(
        carrier.position,
        context.goalPosition,
      );

      if (
        distance < GOALKEEPER_CONSTANTS.MAX_RUSH_DISTANCE &&
        distanceToGoal < GOALKEEPER_CONSTANTS.RUSH_ZONE_DISTANCE &&
        goalkeeper.attributes.oneOnOnes >= 8
      ) {
        reasoning.push("Attacker with the ball approaching the goalkeeper.");

        return baseDecision("RUSH_OUT", {
          targetPosition: this.getRushPosition(carrier.position, context),
          targetPlayerId: carrier.playerId,
        });
      }
    }

    // Assess a potential cross or aerial ball.
    const distanceToBall = PitchService.getDistance(
      goalkeeper.position,
      ball.position,
    );

    if (
      ball.height > 0.5 &&
      distanceToBall < GOALKEEPER_CONSTANTS.CLAIM_CROSS_RADIUS &&
      ball.possessionTeamId === null
    ) {
      reasoning.push("Unclaimed aerial ball near goalkeeper.");
      const targetPosition = PitchService.clampPosition({
        x: ball.position.x + ball.velocity.x * 0.3,
        y: ball.position.y + ball.velocity.y * 0.3,
      });

      if (goalkeeper.attributes.aerialAbility >= 12) {
        return baseDecision("CLAIM_CROSS", {
          targetPosition,
        });
      }

      return baseDecision("PUNCH", {
        saveType: "PUNCH",
        targetPosition,
      });
    }

    const chaseTarget = this.getLooseBallTarget(context);

    if (chaseTarget) {
      if (this.getLooseBallPressure(context) >= 0.65) {
        reasoning.push("Loose ball under heavy pressure: clearing.");

        return baseDecision("CLEAR", {
          targetPosition: chaseTarget,
        });
      }

      reasoning.push("Chasing a loose ball.");

      return baseDecision("RUSH_OUT", {
        targetPosition: chaseTarget,
      });
    }

    // Otherwise maintain the optimal position.
    const targetPosition = this.positioningService.getOptimalPosition(
      ball.position,
      context.goalPosition,
      context.attackingDirection,
    );

    reasoning.push("Maintaining defensive goalkeeping position.");

    if (
      this.positioningService.shouldAdjustPosition(
        goalkeeper.position,
        targetPosition,
      )
    ) {
      return baseDecision("ADJUST_POSITION", {
        targetPosition,
      });
    }

    return baseDecision("HOLD_POSITION");
  }

  private getLooseBallTarget(context: GoalkeeperContext): Vector2D | null {
  const { goalkeeper, ball, goalPosition } = context;
  if (ball.possessionPlayerId !== null || ball.height > 2.5) return null;

  const sign = context.attackingDirection === "LEFT_TO_RIGHT" ? 1 : -1;
  const speed = Math.hypot(ball.velocity.x, ball.velocity.y);

  // Our team sent it away from goal: get back, don't follow it.
  if (
    ball.lastTouchTeamId === goalkeeper.teamId &&
    ball.velocity.x * sign > 0
  ) {
    return null;
  }

  if (speed > 8 && ball.velocity.x * sign > 0) return null;

  const keeper = goalkeeper.position;
  const past = (keeper.x - ball.position.x) * sign > 0;
  const friction = BALL_CONSTANTS.GROUND_FRICTION;
  const near = (p: Vector2D) => PitchService.getDistance(p, goalPosition) <= 30;
  // Run slightly beyond the meeting point so he doesn't brake short of it.
  const through = (p: Vector2D) => {
    const d = PitchService.getDistance(keeper, p) || 1;
    return PitchService.clampPosition({
      x: p.x + ((p.x - keeper.x) / d) * 1.5,
      y: p.y + ((p.y - keeper.y) / d) * 1.5,
    });
  };

  let last = ball.position;
  for (let t = 0; t <= 2.5; t += 0.1) {
    const time = friction > 0 ? Math.min(t, speed / friction) : t;
    const along = speed > 0 ? time - (0.5 * friction * time * time) / speed : 0;
    const point = {
      x: ball.position.x + ball.velocity.x * along,
      y: ball.position.y + ball.velocity.y * along,
    };
    if (!PitchService.isInsidePitch(point)) break;
    last = point;

    const mine = PitchService.getDistance(keeper, point) / 6;
    if (!near(point) || mine > t + 0.2) continue;

    const beaten = context.opponents.some(
      (o) => PitchService.getDistance(o.position, point) / 6.5 + 0.3 < mine);
    const covered = context.teammates.some(
      (m) => PitchService.getDistance(m.position, point) + 4 < mine * 6);
    return !past && (beaten || covered) ? null : through(point);
  }

  // Can't meet it in time, but it's behind him: still go after it.
  return past && near(last) ? through(last) : null;
}

  private getLooseBallPressure(context: GoalkeeperContext): number {
    const distances = context.opponents
      .map((opponent) =>
        PitchService.getDistance(
          context.goalkeeper.position,
          opponent.position,
        ),
      )
      .sort((a, b) => a - b);

    if (distances.length === 0) return 0;

    const pressureFromDistance = (distance: number) =>
      Math.max(
        0,
        Math.min(1, (7 - distance) / (7 - 1.5)),
      );

    const first = pressureFromDistance(distances[0]!);
    const second = distances[1] === undefined
      ? 0
      : pressureFromDistance(distances[1]!);

    return Math.min(1, first + 0.3 * second);
  }

  // Stand on the line between the carrier and the middle of the goal, not
  // on the carrier himself. A keeper standing on the ball left the whole
  // goal open (goals were going in with him an average of 11-12 m from where
  // the ball crossed the line).
  private getRushPosition(
    position: Vector2D,
    context: GoalkeeperContext,
  ): Vector2D {
    const goal = context.goalPosition;
    const dx = position.x - goal.x;
    const dy = position.y - goal.y;
    const distance = Math.hypot(dx, dy);

    if (distance < 0.01) return goal;

    const out = Math.max(
      RUSH_POSITIONING.MIN_OUT,
      Math.min(
        RUSH_POSITIONING.MAX_OUT,
        distance * RUSH_POSITIONING.FRACTION,
        GOALKEEPER_CONSTANTS.MAX_RUSH_FROM_GOAL,
      ),
    );
    const ratio = out / distance;

    return {
      x: goal.x + dx * ratio,
      y: goal.y + dy * ratio,
    };
  }
}