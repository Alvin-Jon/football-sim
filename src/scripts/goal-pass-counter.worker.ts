import { parentPort } from "node:worker_threads";
import { BAYVIEW, MANFIELD } from "../db/teams/index.js";
import { MatchEngineService } from "../modules/football-simulation/services/match-engine.service.js";
import { MatchInitializationService } from "../modules/football-simulation/services/match-initialization.service.js";
import type { GoalMatchEvent, MatchState } from "../modules/football-simulation/types/match.types.js";

interface MatchJob {
  matchNumber: number;
  seed: number;
}

interface GoalSummary {
  minute: number;
  second: number;
  teamName: string;
  scorerName: string;
  assistName: string | null;
  passesBeforeGoal: number;
}

interface MatchSummary {
  matchNumber: number;
  homeTeamName: string;
  awayTeamName: string;
  homeScore: number;
  awayScore: number;
  goals: GoalSummary[];
}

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

function getPlayerName(teamId: string, playerId: string | null): string {
  if (!playerId) return "Unknown scorer";
  const team = [BAYVIEW, MANFIELD].find((item) => item.id === teamId);
  return team?.players.find((player) => player.id === playerId)?.name
    ?? "Unknown player";
}

function playMatch(job: MatchJob): MatchSummary {
  let possessionTeamId: string | null = null;
  let consecutivePasses = 0;
  const onPassCompleted = (teamId: string) => {
    if (possessionTeamId !== teamId) {
      possessionTeamId = teamId;
      consecutivePasses = 0;
    }
    consecutivePasses++;
  };
  const engine = new MatchEngineService(
    TICK_RATE,
    mulberry32(job.seed),
    onPassCompleted,
  );
  let match = MatchInitializationService.initialize(
    `goal-pass-${job.matchNumber}`,
    BAYVIEW,
    MANFIELD,
  );
  match = engine.start(match);

  const goals: GoalSummary[] = [];

  const trackTick = () => {
    const priorEventCount = match.events.length;
    match = engine.tick(match);

    const newGoals = match.events
      .slice(priorEventCount)
      .filter((event): event is GoalMatchEvent => event.type === "GOAL");

    if (newGoals.length > 0) {
      for (let index = 0; index < newGoals.length; index++) {
        const goal = newGoals[index];
        if (!goal) continue;

        goals.push({
          minute: goal.minute,
          second: goal.second,
          teamName:
            goal.teamId === match.homeTeam.id
              ? match.homeTeam.name
              : match.awayTeam.name,
          scorerName: getPlayerName(goal.teamId, goal.scorerId),
          assistName: goal.assistPlayerId
            ? getPlayerName(goal.teamId, goal.assistPlayerId)
            : null,
          passesBeforeGoal: consecutivePasses,
        });

        possessionTeamId = null;
        consecutivePasses = 0;
      }

      if (match.ball.possessionTeamId !== null) {
        possessionTeamId = match.ball.possessionTeamId;
      }
    } else {
      const currentPossessionTeamId = match.ball.possessionTeamId;
      if (
        currentPossessionTeamId !== null &&
        currentPossessionTeamId !== possessionTeamId
      ) {
        possessionTeamId = currentPossessionTeamId;
        consecutivePasses = 0;
      }
    }
  };

  while (match.clock.halfElapsedSeconds < match.clock.halfEndSeconds) {
    trackTick();
  }

  match = engine.finishFirstHalf(match);
  match = engine.startSecondHalf(match);

  while (match.clock.halfElapsedSeconds < match.clock.halfEndSeconds) {
    trackTick();
  }

  match = engine.finishMatch(match);

  return {
    matchNumber: job.matchNumber,
    homeTeamName: match.homeTeam.name,
    awayTeamName: match.awayTeam.name,
    homeScore: match.homeTeamState.score,
    awayScore: match.awayTeamState.score,
    goals,
  };
}

if (!parentPort) {
  throw new Error("goal-pass-counter.worker must be run as a worker thread");
}

const port = parentPort;
port.on("message", (job: MatchJob) => {
  port.postMessage(playMatch(job));
});
