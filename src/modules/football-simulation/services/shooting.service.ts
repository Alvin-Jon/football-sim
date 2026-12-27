import type { Player } from "../types/player.types.js";
import type { PlayerMatchState } from "../types/player-state.types.js";
import type { BallState } from "../types/match.types.js";
import type { Vector2D } from "../types/pitch.types.js";
import type { TeamMomentum } from "../types/team-state.types.js";

import type {
  ShotOptions,
  ShotResult,
  ShotTechnique,
} from "../types/shooting.types.js";

import { PitchService } from "./pitch.service.js";
import { BallInteractionService } from "./ball-interaction.service.js";

import { SHOOTING_CONSTANTS } from "../constants/shooting.constants.js";
import { PITCH_DIMENSIONS } from "../constants/pitch.constants.js";

export class ShootingService {
  constructor(
    private readonly ballInteractionService: BallInteractionService,
    private readonly random: () => number = Math.random,
  ) {}

  executeShot(
    player: Player,
    playerState: PlayerMatchState,
    ball: BallState,
    options: ShotOptions,
    opponents: PlayerMatchState[] = [],
    teamMomentum: TeamMomentum = "normal",
  ): ShotResult {
    if (ball.possessionPlayerId !== player.id) {
      return this.failedResult(options, "Player does not possess the ball.");
    }

    const distance = PitchService.getDistance(
      playerState.position,
      options.goalPosition,
    );

    if (!this.isValidTarget(options.targetPosition, options.goalPosition)) {
      return this.failedResult(
        options,
        "Shot target is outside the goal mouth.",
      );
    }

    const pressure = this.calculatePressure(
      playerState,
      opponents,
    );

    const accuracy = this.calculateAccuracy(
      player,
      distance,
      pressure,
      options.technique ?? "FOOT",
      options.executionSkill,
      teamMomentum,
    );

    const actualTargetPosition = this.applyShotError(
      options.targetPosition,
      accuracy,
    );

    const direction = Math.atan2(
      actualTargetPosition.y - ball.position.y,
      actualTargetPosition.x - ball.position.x,
    );

    const power = this.calculatePower(
      player,
      playerState,
      options.type,
      options.technique ?? "FOOT",
      options.executionSkill,
    );

    const verticalSpeed = this.getVerticalSpeed(
      options.type,
      options.technique ?? "FOOT",
    );

    const released = this.ballInteractionService.releaseBall(
      player.id,
      ball,
      {
        horizontalSpeed: power,
        verticalSpeed,
        direction,
      },
    );

    if (!released) {
      return this.failedResult(
        options,
        "Ball release failed.",
      );
    }

    if ((options.technique ?? "FOOT") === "HEADER") {
      ball.height = options.contactHeight ?? 1.5;
      ball.verticalVelocity = verticalSpeed;
    }

    return {
      successful: true,
      type: options.type,
      targetPosition: options.targetPosition,
      actualTargetPosition,
      direction,
      power,
      verticalSpeed,
      accuracy,
      distance,
    };
  }

  private calculateAccuracy(
    player: Player,
    distance: number,
    pressure: number,
    technique: ShotTechnique,
    executionSkillOverride?: number,
    teamMomentum: TeamMomentum = "normal",
  ): number {
    const attributes = player.attributes;
    const executionSkill =
      executionSkillOverride ??
      (technique === "HEADER" ? attributes.heading : attributes.shooting);

    const attributeBonus =
      executionSkill *
        SHOOTING_CONSTANTS.SHOOTING_ACCURACY_WEIGHT +
      attributes.composure *
        SHOOTING_CONSTANTS.COMPOSURE_ACCURACY_WEIGHT;

    const distancePenalty =
      distance * SHOOTING_CONSTANTS.DISTANCE_PENALTY;

    const pressurePenalty =
      pressure * SHOOTING_CONSTANTS.PRESSURE_PENALTY;

    const accuracy =
      SHOOTING_CONSTANTS.BASE_ACCURACY +
      attributeBonus -
      distancePenalty -
      pressurePenalty;
    const momentumMultiplier =
      teamMomentum === "low" ? 0.3 : teamMomentum === "high" ? 1.2 : 1;

    return Math.max(
      SHOOTING_CONSTANTS.MIN_ACCURACY,
      Math.min(
        SHOOTING_CONSTANTS.MAX_ACCURACY,
        accuracy * momentumMultiplier,
      ),
    );
  }

  private calculatePower(
    player: Player,
    playerState: PlayerMatchState,
    type: ShotOptions["type"],
    technique: ShotTechnique,
    executionSkillOverride?: number,
  ): number {
    const attributes = player.attributes;

    const normalizedStrength =
      (attributes.strength - 1) / 19;

    const executionSkill =
      executionSkillOverride ??
      (technique === "HEADER" ? attributes.heading : attributes.shooting);
    const normalizedExecutionSkill =
      (executionSkill - 1) / 19;

    const basePower =
      SHOOTING_CONSTANTS.MIN_SHOT_POWER +
      normalizedStrength *
        (
          SHOOTING_CONSTANTS.MAX_SHOT_POWER -
          SHOOTING_CONSTANTS.MIN_SHOT_POWER
        );

    const executionBonus = normalizedExecutionSkill * 2;

    const multiplier = this.getPowerMultiplier(type);
    const stamina = Math.max(0, Math.min(100, playerState.stamina)) / 100;
    const staminaMultiplier =
      SHOOTING_CONSTANTS.MIN_STAMINA_POWER_MULTIPLIER +
      stamina * (1 - SHOOTING_CONSTANTS.MIN_STAMINA_POWER_MULTIPLIER);

    return (basePower + executionBonus) * multiplier * staminaMultiplier;
  }

  private getPowerMultiplier(
    type: ShotOptions["type"],
  ): number {
    switch (type) {
      case "PLACED":
        return SHOOTING_CONSTANTS.PLACED_POWER_MULTIPLIER;

      case "POWER":
        return SHOOTING_CONSTANTS.POWER_SHOT_MULTIPLIER;

      case "CHIP":
        return SHOOTING_CONSTANTS.CHIP_POWER_MULTIPLIER;
    }
  }

  private getVerticalSpeed(
    type: ShotOptions["type"],
    technique: ShotTechnique,
  ): number {
    if (technique === "HEADER") return -1.5;

    switch (type) {
      case "PLACED":
        return SHOOTING_CONSTANTS.PLACED_VERTICAL_SPEED;

      case "POWER":
        return SHOOTING_CONSTANTS.POWER_VERTICAL_SPEED;

      case "CHIP":
        return SHOOTING_CONSTANTS.CHIP_VERTICAL_SPEED;
    }
  }

  private calculatePressure(
    playerState: PlayerMatchState,
    opponents: PlayerMatchState[],
  ): number {
    if (opponents.length === 0) return 0;

    const nearestOpponent = Math.min(
      ...opponents.map((opponent) =>
        PitchService.getDistance(
          playerState.position,
          opponent.position,
        ),
      ),
    );

    if (nearestOpponent < 1.5) return 2;
    if (nearestOpponent < 3) return 1;
    if (nearestOpponent < 5) return 0.5;

    return 0;
  }

  private applyShotError(
    target: Vector2D,
    accuracy: number,
  ): Vector2D {
    const errorDistance =
      (1 - accuracy) *
      SHOOTING_CONSTANTS.MAX_ERROR_DISTANCE;

    const angle = this.random() * Math.PI * 2;
    const magnitude = this.random() * errorDistance;

    return {
      x: target.x + Math.cos(angle) * magnitude,
      y: target.y + Math.sin(angle) * magnitude,
    };
  }

  private isValidTarget(
    target: Vector2D,
    goal: Vector2D,
  ): boolean {
    const halfGoalWidth = PITCH_DIMENSIONS.goalWidth / 2;

    const minY = goal.y - halfGoalWidth;
    const maxY = goal.y + halfGoalWidth;

    return (
      Math.abs(target.x - goal.x) <=
        SHOOTING_CONSTANTS.GOAL_MOUTH_TOLERANCE &&
      target.y >= minY &&
      target.y <= maxY
    );
  }

  private failedResult(
    options: ShotOptions,
    message: string,
  ): ShotResult {
    return {
      successful: false,
      type: options.type,
      targetPosition: options.targetPosition,
      actualTargetPosition: options.targetPosition,
      direction: 0,
      power: 0,
      verticalSpeed: 0,
      accuracy: 0,
      distance: 0,
      message,
    };
  }
}