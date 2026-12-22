import { PITCH_DIMENSIONS } from "../constants/pitch.constants.js";

export class PostShotXgService {
  static calculate(
    xg: number,
    placementY: number,
    height: number,
    ballSpeed: number,
  ): number {
    const halfWidth = PITCH_DIMENSIONS.goalWidth / 2;
    const halfHeight = PITCH_DIMENSIONS.goalHeight / 2;
    const lateral = Math.min(
      1,
      Math.abs(placementY - PITCH_DIMENSIONS.width / 2) / halfWidth,
    );
    const vertical = Math.min(
      1,
      Math.abs(height - halfHeight) / halfHeight,
    );
    const cornerness = Math.max(lateral, vertical * 0.8);
    const safeXg = Math.max(Number.EPSILON, Math.min(1 - Number.EPSILON, xg));
    const base = Math.log(safeXg / (1 - safeXg));
    const logit = base + 1.6 * cornerness - 0.6 + 0.03 * ballSpeed;

    return 1 / (1 + Math.exp(-logit));
  }
}
