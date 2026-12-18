import type { Vector2D } from "../types/pitch.types.js";
import type { PlayingDirection } from "../types/match.types.js";
import { PITCH_DIMENSIONS } from "../constants/pitch.constants.js";
import { PitchService } from "./pitch.service.js";

export type FoulRestartType = "FREE_KICK" | "PENALTY";

export interface FoulRestart {
  type: FoulRestartType;
  position: Vector2D;
}

export class FoulRestartService {
  private static readonly PENALTY_AREA_DEPTH = 16.5;
  private static readonly PENALTY_AREA_HALF_WIDTH = 20.16;
  private static readonly PENALTY_SPOT_DISTANCE = 11;

  static create(
    position: Vector2D,
    attackingDirection: PlayingDirection,
  ): FoulRestart {
    const goalX =
      attackingDirection === "LEFT_TO_RIGHT" ? PITCH_DIMENSIONS.length : 0;
    const insidePenaltyArea =
      (goalX === 0
        ? position.x <= FoulRestartService.PENALTY_AREA_DEPTH
        : position.x >=
          PITCH_DIMENSIONS.length - FoulRestartService.PENALTY_AREA_DEPTH) &&
      Math.abs(position.y - PITCH_DIMENSIONS.width / 2) <=
        FoulRestartService.PENALTY_AREA_HALF_WIDTH;

    return insidePenaltyArea
      ? {
          type: "PENALTY",
          position: {
            x:
              goalX === 0
                ? FoulRestartService.PENALTY_SPOT_DISTANCE
                : PITCH_DIMENSIONS.length -
                  FoulRestartService.PENALTY_SPOT_DISTANCE,
            y: PITCH_DIMENSIONS.width / 2,
          },
        }
      : {
          type: "FREE_KICK",
          position: PitchService.clampPosition(position),
        };
  }
}
