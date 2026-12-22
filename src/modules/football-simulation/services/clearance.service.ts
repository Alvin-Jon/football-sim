import type { DecisionPlayer } from "../types/decision.types.js";
import type { Vector2D } from "../types/pitch.types.js";
import { PITCH_DIMENSIONS } from "../constants/pitch.constants.js";
import { PitchService } from "./pitch.service.js";

export class ClearanceService {
  static chooseClearance(
    from: Vector2D,
    attackSign: number,
    opponents: DecisionPlayer[],
    _seedKey: string,
  ): number {
    let best = { angle: 0, score: -Infinity };

    for (const degrees of [-55, -35, -15, 15, 35, 55]) {
      const angle = (degrees * Math.PI) / 180;
      const landing = {
        x: from.x + attackSign * Math.cos(angle) * 28,
        y: from.y + Math.sin(angle) * 28,
      };
      const nearest = Math.min(
        ...opponents.map((opponent) =>
          PitchService.getDistance(opponent.state.position, landing),
        ),
      );
      const wide =
        Math.abs(landing.y - PITCH_DIMENSIONS.width / 2) /
        (PITCH_DIMENSIONS.width / 2);
      const score = Math.min(nearest, 15) + wide * 6;

      if (score > best.score) best = { angle, score };
    }

    return best.angle;
  }
}
