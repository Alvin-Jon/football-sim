import { PITCH_DIMENSIONS } from "../constants/pitch.constants.js";
import type { Vector2D } from "../types/pitch.types.js";

export interface ShotFeatures {
  from: Vector2D;
  goal: Vector2D;
  technique: "FOOT" | "HEADER";
  isPenalty?: boolean;
  isFreeKick?: boolean;
  nearestDefender: number;
  blockers: number;
}

export class ExpectedGoalsService {
  // Calibrated against the 20-match sample's open-play outcomes.
  private static readonly OPEN_PLAY_INTERCEPT = -2.14;

  static calculate(features: ShotFeatures): number {
    if (features.isPenalty) return 0.78;

    const dx = Math.max(0.5, Math.abs(features.goal.x - features.from.x));
    const dy = Math.abs(features.from.y - features.goal.y);
    const width = PITCH_DIMENSIONS.goalWidth;
    const distance = Math.hypot(dx, dy);
    const angle = Math.atan2(
      width * dx,
      dx * dx + dy * dy - (width / 2) ** 2,
    );

    let logit =
      ExpectedGoalsService.OPEN_PLAY_INTERCEPT +
      1.9 * angle -
      0.115 * distance;

    if (features.technique === "HEADER") logit -= 0.55;
    if (features.isFreeKick) logit -= 0.5;
    if (features.nearestDefender < 1.5) logit -= 0.5;
    else if (features.nearestDefender < 3) logit -= 0.25;
    logit -= 0.35 * Math.min(features.blockers, 3);

    return 1 / (1 + Math.exp(-logit));
  }
}
