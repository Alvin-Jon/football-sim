import type { Player } from "../types/player.types.js";

import type {
  PlayerMatchState,
} from "../types/player-state.types.js";

import type { Vector2D } from "../types/pitch.types.js";
import { STAMINA_CONSTANTS } from "../constants/stamina.constants.js";

export class PlayerService {
  static createPlayerState(
    player: Player,
    startingPosition: Vector2D,
  ): PlayerMatchState {
    const stamina = Math.max(
      0,
      Math.min(STAMINA_CONSTANTS.MAX_STAMINA, player.attributes.condition),
    );

    return {
      playerId: player.id,

      position: { ...startingPosition },

      velocity: {
        x: 0,
        y: 0,
      },

      direction: 0,

      currentSpeed: 0,

      stamina,

      currentAction: "IDLE",

      targetPosition: null,

      isMoving: false,
    };
  }

  static setTargetPosition(
    state: PlayerMatchState,
    target: Vector2D,
  ): PlayerMatchState {
    return {
      ...state,

      targetPosition: { ...target },

      isMoving: true,
    };
  }

  static clearTargetPosition(
    state: PlayerMatchState,
  ): PlayerMatchState {
    return {
      ...state,

      targetPosition: null,

      isMoving: false,
    };
  }
}