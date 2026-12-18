import type { MatchClock } from "../types/match.types.js";

export class MatchClockService {
  static update(
    clock: MatchClock,
    deltaTime: number,
  ): MatchClock {
    const halfElapsedSeconds = Number(
      Math.min(
        clock.halfEndSeconds,
        clock.halfElapsedSeconds + deltaTime,
      ).toFixed(2),
    );
    const elapsedSeconds = Number(
      (clock.elapsedSeconds + halfElapsedSeconds - clock.halfElapsedSeconds).toFixed(2),
    );
    const totalSeconds =
      (clock.half - 1) * 45 * 60 + Math.floor(halfElapsedSeconds);

    return {
      ...clock,
      elapsedSeconds,
      halfElapsedSeconds,
      minute: Math.floor(totalSeconds / 60),
      second: totalSeconds % 60,
    };
  }

  static startSecondHalf(
    clock: MatchClock,
    addedTimeSeconds: number,
  ): MatchClock {
    if (!Number.isInteger(addedTimeSeconds) || addedTimeSeconds < 60 || addedTimeSeconds > 600) {
      throw new Error("Added time must be between 60 and 600 seconds");
    }

    return {
      ...clock,
      half: 2,
      minute: 45,
      second: 0,
      halfElapsedSeconds: 0,
      addedTimeSeconds,
      halfEndSeconds: 45 * 60 + addedTimeSeconds,
    };
  }
}