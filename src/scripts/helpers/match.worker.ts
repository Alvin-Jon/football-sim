import { parentPort } from "node:worker_threads";
import { MatchEngineService } from "../../modules/football-simulation/services/match-engine.service.js";
import { MatchInitializationService } from "../../modules/football-simulation/services/match-initialization.service.js";
import { MatchRatingService } from "../../modules/football-simulation/services/match-rating.service.js";
import { createManagerSides } from "../../modules/Manager-sim/manager-setup.service.js";
import type { MatchJob, MatchResult } from "./run-fixtures.js";

const TICK_RATE = Number(process.env.MATCH_TICK_RATE ?? 20);
type Match = ReturnType<typeof MatchInitializationService.initialize>;
type ManagerSides = ReturnType<typeof createManagerSides>;

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

async function runManagerDecisions(
  match: Match,
  managers: ManagerSides,
): Promise<void> {
  for (const manager of [managers.home, managers.away]) {
    const actions = await manager.brain.decide(manager.seat.view(match));
    for (const action of actions) {
      manager.seat.apply(match, action);
    }
  }
}

function countSentOff(match: Match): number {
  const sides = [
    [match.homeTeam, match.homeTeamState],
    [match.awayTeam, match.awayTeamState],
  ] as const;
  return sides.reduce(
    (total, [team, state]) =>
      total + team.players.filter((player) => state.playerStates[player.id]?.sentOff).length,
    0,
  );
}

async function runHalf(
  match: Match,
  half: 1 | 2,
  engine: MatchEngineService,
  managers: ManagerSides | undefined,
  lastCall: { minute: number },
  lastSentOff: { count: number },
): Promise<Match> {
  if (match.clock.half !== half) {
    throw new Error(`Expected half ${half}, got half ${match.clock.half}`);
  }

  while (match.clock.halfElapsedSeconds < match.clock.halfEndSeconds) {
    match = engine.tick(match);
    if (!managers) continue;

    const sentOff = countSentOff(match);
    const stoppage =
      match.restart !== null &&
      match.clock.minute - lastCall.minute >= 5;
    const newDismissal =
      match.restart !== null && sentOff !== lastSentOff.count;
    if (stoppage || newDismissal) {
      lastCall.minute = match.clock.minute;
      lastSentOff.count = sentOff;
      await runManagerDecisions(match, managers);
    }
  }

  return match;
}

async function playMatch(job: MatchJob): Promise<MatchResult> {
  const engine = new MatchEngineService(TICK_RATE, mulberry32(job.seed));
  let managers: ManagerSides | undefined;

  if (job.managerBrain) {
    if (!job.home.squadName || !job.away.squadName) {
      throw new Error("Manager matches require imported squads for both teams");
    }
    if (!job.homeSquad || !job.awaySquad) {
      throw new Error("Manager matches require current full-squad data");
    }
    managers = createManagerSides(
      job.home,
      job.home.squadName,
      job.away,
      job.away.squadName,
      job.neutralVenue,
      { home: job.homeSquad, away: job.awaySquad },
    );
  }

  let match = MatchInitializationService.initialize(
    job.matchId,
    managers?.home.team ?? job.home,
    managers?.away.team ?? job.away,
    job.neutralVenue,
  );
  const startingPlayerIds = [
    ...(managers?.home.team ?? job.home).players.map((player) => player.id),
    ...(managers?.away.team ?? job.away).players.map((player) => player.id),
  ];
  const benchPlayerIds = managers
    ? [
      ...managers.home.seat.view(match).bench.map((player) => player.id),
      ...managers.away.seat.view(match).bench.map((player) => player.id),
    ]
    : [];

  if (managers) await runManagerDecisions(match, managers);
  match = engine.start(match);

  const lastCall = { minute: 0 };
  const lastSentOff = { count: 0 };
  match = await runHalf(match, 1, engine, managers, lastCall, lastSentOff);

  match = engine.finishFirstHalf(match);
  if (managers) {
    lastSentOff.count = countSentOff(match);
    await runManagerDecisions(match, managers);
    lastCall.minute = match.clock.minute;
  }

  match = engine.startSecondHalf(match);
  lastCall.minute = match.clock.minute;
  match = await runHalf(match, 2, engine, managers, lastCall, lastSentOff);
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
    startingPlayerIds,
    benchPlayerIds,
    ratings: MatchRatingService.rateAll(match),
    conditioningByPlayer: Object.fromEntries(
      match.playerRoster.map((player) => [
        player.id,
        {
          condition: player.attributes.condition,
          fatigue: player.attributes.fatigue,
        },
      ]),
    ),
  };
}

if (!parentPort) {
  throw new Error("match.worker must be run as a worker thread");
}
const port = parentPort;

port.on("message", (job: MatchJob) => {
  void playMatch(job).then(
    (result) => port.postMessage(result),
    (error: unknown) => {
      throw error;
    },
  );
});
