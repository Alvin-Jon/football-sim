import { parentPort } from "node:worker_threads";
import { MatchEngineService } from "../../modules/football-simulation/services/match-engine.service.js";
import { MatchInitializationService } from "../../modules/football-simulation/services/match-initialization.service.js";
import { MatchRatingService } from "../../modules/football-simulation/services/match-rating.service.js";
import type { MatchJob, MatchResult } from "./run-fixtures.js";

const TICK_RATE = 20;

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function playMatch(job: MatchJob): MatchResult {
  const engine = new MatchEngineService(TICK_RATE, mulberry32(job.seed));

  let match = MatchInitializationService.initialize(
    job.matchId,
    job.home,
    job.away,
    job.neutralVenue,
  );

  match = engine.start(match);

  while (match.clock.halfElapsedSeconds < match.clock.halfEndSeconds) {
    match = engine.tick(match);
  }

  match = engine.finishFirstHalf(match);
  match = engine.startSecondHalf(match);

  while (match.clock.halfElapsedSeconds < match.clock.halfEndSeconds) {
    match = engine.tick(match);
  }

  match = engine.finishMatch(match);

  return {
    matchId: job.matchId,
    statistics: match.statistics,
    events: match.events,
    referee: match.referee,
    sentOffPlayerIds: [
      ...Object.values(match.homeTeamState.playerStates),
      ...Object.values(match.awayTeamState.playerStates),
    ].filter((state) => state.sentOff).map((state) => state.playerId),
    ratings: MatchRatingService.rateAll(match),
  };
}

if (!parentPort) {
  throw new Error("match.worker must be run as a worker thread");
}
const port = parentPort;

port.on("message", (job: MatchJob) => {
  port.postMessage(playMatch(job));
});