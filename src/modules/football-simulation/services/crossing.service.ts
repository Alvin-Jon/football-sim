import type { BallState } from "../types/match.types.js";
import type { Player } from "../types/player.types.js";
import type { Vector2D } from "../types/pitch.types.js";
import { BALL_CONSTANTS } from "../constants/ball.constants.js";
import { PITCH_DIMENSIONS } from "../constants/pitch.constants.js";
import { BallInteractionService } from "./ball-interaction.service.js";
import { BallTrajectoryService } from "./ball-trajectory.service.js";
import { PitchService } from "./pitch.service.js";

export type CrossingType = "FLOATED" | "WHIPPED" | "CUTBACK";

export interface CrossZone {
  name: string;
  point: Vector2D;
}

export interface CrossingOptions {
  type: CrossingType;
  targetPosition: Vector2D;
  pressure: number;
  crossingSkill?: number;
}

export interface CrossingResult {
  successful: boolean;
  type: CrossingType;
  targetPosition: Vector2D;
  actualTargetPosition: Vector2D;
  direction: number;
  horizontalSpeed: number;
  verticalSpeed: number;
  flightTime: number;
  message?: string;
}

interface LaunchSolution {
  direction: number;
  horizontalSpeed: number;
  verticalSpeed: number;
  flightTime: number;
}

export class CrossingService {
  private static readonly TRAJECTORY_INTERVAL = 0.05;

  constructor(
    private readonly trajectory: BallTrajectoryService,
    private readonly ballInteraction: BallInteractionService,
    private readonly random: () => number = Math.random,
  ) {}

  static getZones(
    origin: Vector2D,
    goal: Vector2D,
  ): CrossZone[] {
    const attackSign = goal.x > PITCH_DIMENSIONS.length / 2 ? 1 : -1;
    const nearSide = origin.y < PITCH_DIMENSIONS.width / 2 ? -1 : 1;
    const centerY = PITCH_DIMENSIONS.width / 2;

    return [
      {
        name: "Near post",
        point: PitchService.clampPosition({
          x: goal.x - attackSign * 7,
          y: goal.y + nearSide * 2.8,
        }),
      },
      {
        name: "Penalty spot",
        point: PitchService.clampPosition({
          x: goal.x - attackSign * 17,
          y: centerY,
        }),
      },
      {
        name: "Far post",
        point: PitchService.clampPosition({
          x: goal.x - attackSign * 7,
          y: goal.y - nearSide * 2.8,
        }),
      },
      {
        name: "Cutback",
        point: PitchService.clampPosition({
          x: goal.x - attackSign * 12,
          y: centerY - nearSide * 8,
        }),
      },
    ];
  }

  static typeFor(
    origin: Vector2D,
    goal: Vector2D,
    target: Vector2D,
  ): CrossingType {
    const closestZone = this.getZones(origin, goal).reduce((closest, zone) =>
      PitchService.getDistance(zone.point, target) <
      PitchService.getDistance(closest.point, target)
        ? zone
        : closest,
    );

    if (closestZone.name === "Cutback") return "CUTBACK";
    if (closestZone.name === "Near post" || closestZone.name === "Far post") {
      return "WHIPPED";
    }
    return "FLOATED";
  }

  static pressureFrom(distance: number): number {
    return Math.max(0, Math.min(1, (5 - distance) / 5));
  }

  execute(
    player: Player,
    teamId: string,
    ball: BallState,
    options: CrossingOptions,
  ): CrossingResult {
    const failedResult = (message: string): CrossingResult => ({
      successful: false,
      type: options.type,
      targetPosition: options.targetPosition,
      actualTargetPosition: options.targetPosition,
      direction: 0,
      horizontalSpeed: 0,
      verticalSpeed: 0,
      flightTime: 0,
      message,
    });

    if (ball.possessionPlayerId !== player.id) {
      return failedResult("Player does not possess the ball.");
    }

    const targetPosition = this.applyTargetError(
      options.targetPosition,
      options.crossingSkill ?? player.attributes.crossing,
      options.pressure,
    );
    const solution = this.solveLaunch(
      ball,
      targetPosition,
      this.arrivalHeight(options.type),
      options.crossingSkill ?? player.attributes.crossing,
    );

    if (!solution) {
      return failedResult("No valid crossing trajectory was found.");
    }

    const released = this.ballInteraction.releaseBall(player.id, ball, {
      direction: solution.direction,
      horizontalSpeed: solution.horizontalSpeed,
      verticalSpeed: solution.verticalSpeed,
    });

    if (!released) {
      return failedResult("Ball release failed.");
    }

    ball.lastTouchTeamId = teamId;

    return {
      successful: true,
      type: options.type,
      targetPosition,
      actualTargetPosition: targetPosition,
      direction: solution.direction,
      horizontalSpeed: solution.horizontalSpeed,
      verticalSpeed: solution.verticalSpeed,
      flightTime: solution.flightTime,
    };
  }

  private solveLaunch(
    ball: BallState,
    target: Vector2D,
    arrivalHeight: number,
    crossing: number,
  ): LaunchSolution | null {
    const dx = target.x - ball.position.x;
    const dy = target.y - ball.position.y;
    const distance = Math.hypot(dx, dy);
    if (distance < 1) return null;

    const direction = Math.atan2(dy, dx);
    const maxHorizontalSpeed = 14 + crossing * 0.5;
    let best: { solution: LaunchSolution; score: number } | undefined;

    for (let flightTime = 0.8; flightTime <= 3; flightTime += 0.1) {
      const horizontalSpeed = distance / flightTime;
      if (horizontalSpeed < 4 || horizontalSpeed > maxHorizontalSpeed) continue;

      const verticalSpeed =
        (arrivalHeight +
          0.5 * BALL_CONSTANTS.GRAVITY * flightTime ** 2 +
          0.5 *
            BALL_CONSTANTS.GRAVITY *
            flightTime *
            CrossingService.TRAJECTORY_INTERVAL) /
        flightTime;
      const initialBall: BallState = {
        ...ball,
        position: { ...ball.position },
        velocity: {
          x: Math.cos(direction) * horizontalSpeed,
          y: Math.sin(direction) * horizontalSpeed,
        },
        height: 0,
        verticalVelocity: verticalSpeed,
        possessionPlayerId: null,
        possessionTeamId: null,
      };
      const trajectory = this.trajectory.predict(
        initialBall,
        flightTime,
        CrossingService.TRAJECTORY_INTERVAL,
      );
      const arrival = this.trajectory.getPositionAtTime(trajectory, flightTime);
      if (!arrival || arrival.height <= 0 || arrival.verticalVelocity >= 0) {
        continue;
      }

      const positionError = PitchService.getDistance(arrival.position, target);
      const heightError = Math.abs(arrival.height - arrivalHeight);
      const score =
        positionError + heightError * 2 + Math.max(0, verticalSpeed - 11) * 0.1;

      if (!best || score < best.score) {
        best = {
          solution: {
            direction,
            horizontalSpeed,
            verticalSpeed,
            flightTime,
          },
          score,
        };
      }
    }

    return best?.solution ?? null;
  }

  private arrivalHeight(type: CrossingType): number {
    switch (type) {
      case "FLOATED":
        return 2.05;
      case "WHIPPED":
        return 1.55;
      case "CUTBACK":
        return 0.35;
    }
  }

  private applyTargetError(
    target: Vector2D,
    crossing: number,
    pressure: number,
  ): Vector2D {
    const errorRadius =
      0.45 + (20 - Math.max(1, Math.min(20, crossing))) * 0.12 +
      Math.max(0, pressure) * 0.25;
    const angle = this.random() * Math.PI * 2;
    const distance = Math.sqrt(this.random()) * errorRadius;

    return PitchService.clampPosition({
      x: target.x + Math.cos(angle) * distance,
      y: target.y + Math.sin(angle) * distance,
    });
  }
}
