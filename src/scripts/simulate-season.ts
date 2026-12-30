import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { CLUB_TEAMS } from "../db/teams/premier-league-teams.js";
import { COMPETITION_TEAMS as PRO_LEAGUE_TEAMS } from "../db/teams/index.js";
import { loadTeamRoster, type TeamRoster } from "../db/teams/team-squad.service.js";
import { PositionInfluenceService } from "../modules/football-simulation/services/position-influence.service.js";
import { PlayerConditioningService } from "../modules/football-simulation/services/player-conditioning.service.js";
import type {
  Player,
  PlayerPosition,
} from "../modules/football-simulation/types/player.types.js";
import type { PlayerMatchStatistics } from "../modules/football-simulation/types/statistics.types.js";
import type { Team } from "../modules/football-simulation/types/team.types.js";
import { runFixtures, type MatchResult } from "./helpers/run-fixtures.js";
import { createRoundRobinMatchdays } from "./helpers/round-robin-schedule.js";

const BASE_SEED = Number(process.argv[2] ?? 1);
const LEGS = process.argv[3] === "1" ? 1 : 2;
const OUTPUT = resolve(process.argv[4] ?? "season-results.json");
const LEAGUE = process.argv[5] ?? "pro";
const PLAYER_STATS_OUTPUT = resolve(
  process.argv[6] ?? `${LEAGUE}-season-player-stats.json`,
);
const COMPETITION_TEAMS: Team[] = LEAGUE === "premier"
  ? CLUB_TEAMS
  : PRO_LEAGUE_TEAMS;

if (!Number.isInteger(BASE_SEED) || BASE_SEED < 0) {
  throw new Error("Season seed must be a non-negative integer");
}
if (LEAGUE !== "pro" && LEAGUE !== "premier") {
  throw new Error('League must be "pro" or "premier"');
}

const teamRosters = new Map<string, TeamRoster>(
  COMPETITION_TEAMS.map((team) => [team.id, loadTeamRoster(team)]),
);

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

interface Standing {
  teamId: string;
  teamName: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
  points: number;
}

interface PlayerSeasonReport {
  playerId: string;
  playerName: string;
  teamId: string;
  teamName: string;
  overall: number | null;
  position: PlayerPosition;
  role: string;
  appearances: number;
  starts: number;
  benchStarts: number;
  minutesPlayed: number;
  goals: number;
  assists: number;
  passesAttempted: number;
  passesCompleted: number;
  chancesCreated: number;
  shots: number;
  shotsOnTarget: number;
  tackles: number;
  interceptions: number;
  blocks: number;
  clearances: number;
  saves: number;
  cleanSheets: number;
  goalsPrevented: number;
  goalsConceded: number;
  yellowCards: number;
  redCards: number;
  ratingSum: number;
  ratingCount: number;
  averageRating: number;
}

interface Fixture {
  home: (typeof COMPETITION_TEAMS)[number];
  away: (typeof COMPETITION_TEAMS)[number];
}

interface TeamAwardRow {
  position: string;
  playerName: string;
  teamName: string;
  positionCode: PlayerPosition;
  averageRating: number;
  goals: number;
  assists: number;
}

const standings = new Map(
  COMPETITION_TEAMS.map((team) => [
    team.id,
    {
      teamId: team.id,
      teamName: team.name,
      played: 0,
      won: 0,
      drawn: 0,
      lost: 0,
      goalsFor: 0,
      goalsAgainst: 0,
      goalDifference: 0,
      points: 0,
    } satisfies Standing,
  ]),
);

const players = new Map<string, PlayerSeasonReport>();

function createPlayerReport(
  teamId: string,
  teamName: string,
  player: Player,
  overall: number | null,
): PlayerSeasonReport {
  return {
    playerId: player.id,
    playerName: player.name,
    teamId,
    teamName,
    overall,
    position: player.position,
    role: player.position === "GK"
      ? "GOALKEEPER"
      : PositionInfluenceService.getRole(player.position),
    appearances: 0,
    starts: 0,
    benchStarts: 0,
    minutesPlayed: 0,
    goals: 0,
    assists: 0,
    passesAttempted: 0,
    passesCompleted: 0,
    chancesCreated: 0,
    shots: 0,
    shotsOnTarget: 0,
    tackles: 0,
    interceptions: 0,
    blocks: 0,
    clearances: 0,
    saves: 0,
    cleanSheets: 0,
    goalsPrevented: 0,
    goalsConceded: 0,
    yellowCards: 0,
    redCards: 0,
    ratingSum: 0,
    ratingCount: 0,
    averageRating: 0,
  };
}

for (const team of COMPETITION_TEAMS) {
  const roster = teamRosters.get(team.id);
  if (!roster) throw new Error(`Missing roster for ${team.name}`);
  for (const player of roster.players) {
    if (!players.has(player.id)) {
      const overall =
        "overall" in player && typeof player.overall === "number"
          ? player.overall
          : null;
      players.set(
        player.id,
        createPlayerReport(team.id, team.name, player, overall),
      );
    }
  }
}

function addPlayerStats(
  report: PlayerSeasonReport,
  stats: PlayerMatchStatistics,
  started: boolean,
  enteredFromBench: boolean,
): void {
  report.appearances++;
  if (started) report.starts++;
  if (enteredFromBench) report.benchStarts++;
  report.minutesPlayed += stats.minutesPlayed;
  report.goals += stats.goals;
  report.assists += stats.assists;
  report.passesAttempted += stats.passesAttempted;
  report.passesCompleted += stats.passesCompleted;
  report.chancesCreated += stats.chancesCreated;
  report.shots += stats.shots;
  report.shotsOnTarget += stats.shotsOnTarget;
  report.tackles += stats.tacklesAttempted;
  report.interceptions += stats.interceptions;
  report.blocks += stats.blocks;
  report.clearances += stats.clearances;
  report.saves += stats.saves;
  report.goalsPrevented += stats.goalsPrevented;
  report.goalsConceded += stats.goalsConceded;
  report.yellowCards += stats.yellowCards;
  report.redCards += stats.redCards;
}

function finishMatch(
  fixture: Fixture,
  match: MatchResult,
): void {
  const homeRoster = teamRosters.get(fixture.home.id);
  const awayRoster = teamRosters.get(fixture.away.id);
  if (!homeRoster || !awayRoster) {
    throw new Error(`Missing roster for fixture ${fixture.home.name} vs ${fixture.away.name}`);
  }
  PlayerConditioningService.applyUpdates(
    [...homeRoster.players, ...awayRoster.players],
    match.conditioningByPlayer,
  );

  const home = standings.get(fixture.home.id);
  const away = standings.get(fixture.away.id);
  if (!home || !away) {
    throw new Error("Unknown team in season standings");
  }

  const homeGoals = match.statistics.home.goals;
  const awayGoals = match.statistics.away.goals;

  home.played++;
  away.played++;
  home.goalsFor += homeGoals;
  home.goalsAgainst += awayGoals;
  away.goalsFor += awayGoals;
  away.goalsAgainst += homeGoals;

  if (homeGoals > awayGoals) {
    home.won++;
    away.lost++;
    home.points += 3;
  } else if (homeGoals < awayGoals) {
    away.won++;
    home.lost++;
    away.points += 3;
  } else {
    home.drawn++;
    away.drawn++;
    home.points++;
    away.points++;
  }

  home.goalDifference = home.goalsFor - home.goalsAgainst;
  away.goalDifference = away.goalsFor - away.goalsAgainst;

  const startingIds = new Set(match.startingPlayerIds);
  const benchIds = new Set(match.benchPlayerIds);
  const participantIds = [
    ...match.startingPlayerIds,
    ...match.benchPlayerIds.filter((playerId) =>
      (match.statistics.players[playerId]?.minutesPlayed ?? 0) > 0
    ),
  ];
  for (const playerId of participantIds) {
    const report = players.get(playerId);
    const stats = match.statistics.players[playerId];
    if (!report || !stats) {
      throw new Error(`Missing season report or match statistics for ${playerId}`);
    }

    addPlayerStats(
      report,
      stats,
      startingIds.has(playerId),
      !startingIds.has(playerId) && benchIds.has(playerId),
    );
    const conceded = report.teamId === fixture.home.id ? awayGoals : homeGoals;
    if (report.position === "GK" && stats.minutesPlayed > 0 && conceded === 0) {
      report.cleanSheets++;
    }
  }

  for (const rating of match.ratings) {
    const report = players.get(rating.playerId);
    if (!report) continue;
    report.ratingSum += rating.rating;
    report.ratingCount++;
  }
}

const matchdays = createRoundRobinMatchdays(
  COMPETITION_TEAMS,
  LEGS,
  mulberry32(BASE_SEED),
);
const totalMatches = matchdays.reduce((total, matchday) => total + matchday.length, 0);
const startedAt = Date.now();
let completedMatches = 0;

for (let matchdayIndex = 0; matchdayIndex < matchdays.length; matchdayIndex++) {
  const fixtures = matchdays[matchdayIndex]!;
  const matchdayStart = completedMatches;
  const preparedFixtures = fixtures.map((fixture) => {
    const homeRoster = teamRosters.get(fixture.home.id);
    const awayRoster = teamRosters.get(fixture.away.id);
    if (!homeRoster || !awayRoster) {
      throw new Error(`Missing roster for fixture ${fixture.home.name} vs ${fixture.away.name}`);
    }
    if (
      LEAGUE === "premier" &&
      (homeRoster.kind !== "full" || awayRoster.kind !== "full")
    ) {
      throw new Error("Premier League manager matches require full imported squads");
    }
    return {
      fixture,
      homeSquad: homeRoster.kind === "full" ? homeRoster.players : undefined,
      awaySquad: awayRoster.kind === "full" ? awayRoster.players : undefined,
    };
  });
  const matchResults = await runFixtures(
    preparedFixtures.map(({ fixture, homeSquad, awaySquad }, index) => {
      const matchNumber = matchdayStart + index + 1;
      return {
        matchId: `season-${BASE_SEED}-${matchNumber}`,
        seed: BASE_SEED + matchNumber * 1009,
        home: fixture.home,
        away: fixture.away,
        managerBrain: LEAGUE === "premier",
        ...(homeSquad ? { homeSquad } : {}),
        ...(awaySquad ? { awaySquad } : {}),
      };
    }),
    {
      workers: Number(process.env.WORKERS) || undefined,
      onResult: (_result, done) => {
        const totalDone = matchdayStart + done;
        if (totalDone % 20 === 0 || totalDone === totalMatches) {
          console.log(`Season progress: ${totalDone}/${totalMatches} matches`);
        }
      },
    },
  );

  matchResults.forEach((result, index) => {
    const prepared = preparedFixtures[index]!;
    finishMatch(prepared.fixture, result);
  });
  completedMatches += fixtures.length;

  if (matchdayIndex < matchdays.length - 1) {
    PlayerConditioningService.restConditioning(
      [...teamRosters.values()].flatMap((roster) => roster.players),
    );
  }
}

for (const report of players.values()) {
  report.averageRating =
    report.ratingCount === 0 ? 0 : report.ratingSum / report.ratingCount;
}

const sortedStandings = [...standings.values()].sort((a, b) =>
  b.points - a.points ||
  b.goalDifference - a.goalDifference ||
  b.goalsFor - a.goalsFor ||
  a.teamName.localeCompare(b.teamName),
);

const sortedPlayers = [...players.values()].sort((a, b) =>
  b.averageRating - a.averageRating ||
  b.goals - a.goals ||
  b.assists - a.assists ||
  a.playerName.localeCompare(b.playerName),
);

const topPlayers = sortedPlayers.slice(0, 10);
const topGoalscorers = [...players.values()].sort((a, b) =>
  b.goals - a.goals ||
  b.averageRating - a.averageRating ||
  b.assists - a.assists ||
  a.playerName.localeCompare(b.playerName),
).slice(0, 10);
const topAssists = [...players.values()].sort((a, b) =>
  b.assists - a.assists ||
  b.goals - a.goals ||
  b.averageRating - a.averageRating ||
  a.playerName.localeCompare(b.playerName),
).slice(0, 10);

const defenders = sortedPlayers.filter((player) =>
  ["CENTRE_BACK", "FULL_BACK", "DEFENSIVE_MID"].includes(player.role),
).sort((a, b) =>
  b.averageRating - a.averageRating ||
  (b.tackles + b.interceptions + b.blocks) -
    (a.tackles + a.interceptions + a.blocks) ||
  a.playerName.localeCompare(b.playerName),
).slice(0, 5);

const goalkeepers = sortedPlayers.filter((player) =>
  player.position === "GK",
).sort((a, b) =>
  b.averageRating - a.averageRating ||
  b.cleanSheets - a.cleanSheets ||
  b.goalsPrevented - a.goalsPrevented ||
  b.saves - a.saves ||
  a.playerName.localeCompare(b.playerName),
).slice(0, 5);

function asAwardRow(
  position: string,
  report: PlayerSeasonReport,
): TeamAwardRow {
  return {
    position,
    playerName: report.playerName,
    teamName: report.teamName,
    positionCode: report.position,
    averageRating: Number(report.averageRating.toFixed(2)),
    goals: report.goals,
    assists: report.assists,
  };
}

function pickReport(
  pool: PlayerSeasonReport[],
  predicate: (report: PlayerSeasonReport) => boolean,
  used: Set<string>,
): PlayerSeasonReport | undefined {
  return pool.find((report) =>
    !used.has(report.playerId) && predicate(report),
  );
}

const teamOfSeason: TeamAwardRow[] = [];
const used = new Set<string>();

const teamOfSeasonSlots: PlayerPosition[] = [
  "GK",
  "LB",
  "CB",
  "CB",
  "RB",
  "CM",
  "CM",
  "CM",
  "LW",
  "ST",
  "RW",
];

for (const position of teamOfSeasonSlots) {
  const report = pickReport(
    sortedPlayers,
    (player) => player.position === position,
    used,
  );
  if (report) {
    used.add(report.playerId);
    teamOfSeason.push(asAwardRow(position, report));
  }
}

const results = {
  season: {
    seed: BASE_SEED,
    legs: LEGS,
    teams: COMPETITION_TEAMS.length,
    matches: totalMatches,
    durationSeconds: Number(((Date.now() - startedAt) / 1000).toFixed(1)),
  },
  playerConditioningByPlayer: Object.fromEntries(
    [...teamRosters.values()].flatMap((roster) =>
      roster.players.map((player) => [
        player.id,
        {
          condition: player.attributes.condition,
          fatigue: player.attributes.fatigue,
        },
      ]),
    ),
  ),
  standings: sortedStandings,
  awards: {
    topPlayers,
    topGoalscorers,
    topAssists,
    bestDefenders: defenders,
    bestGoalkeepers: goalkeepers,
    teamOfTheSeason: teamOfSeason,
  },
};

writeFileSync(OUTPUT, JSON.stringify(results, null, 2));
const playerUsage = [...players.values()]
  .map((report) => ({
    playerId: report.playerId,
    playerName: report.playerName,
    teamId: report.teamId,
    teamName: report.teamName,
    starts: report.starts,
    benchStarts: report.benchStarts,
    totalMinutesPlayed: report.minutesPlayed,
    overall: report.overall,
  }))
  .sort((a, b) =>
    a.teamName.localeCompare(b.teamName) ||
    a.playerName.localeCompare(b.playerName)
  );
writeFileSync(PLAYER_STATS_OUTPUT, JSON.stringify(playerUsage, null, 2));

console.log("\nFINAL STANDINGS");
console.table(sortedStandings);
console.log("\nTOP 10 PLAYERS (average match rating)");
console.table(topPlayers.map((player) => ({
  player: player.playerName,
  team: player.teamName,
  position: player.position,
  rating: player.averageRating.toFixed(2),
  goals: player.goals,
  assists: player.assists,
})));
console.log("\nTOP 10 GOALSCORERS");
console.table(topGoalscorers.map((player) => ({
  player: player.playerName,
  team: player.teamName,
  goals: player.goals,
  assists: player.assists,
})));
console.log("\nTOP 10 ASSISTS");
console.table(topAssists.map((player) => ({
  player: player.playerName,
  team: player.teamName,
  assists: player.assists,
  goals: player.goals,
})));
console.log("\nTOP 5 DEFENDERS");
console.table(defenders.map((player) => ({
  player: player.playerName,
  team: player.teamName,
  position: player.position,
  rating: player.averageRating.toFixed(2),
  tackles: player.tackles,
  interceptions: player.interceptions,
  blocks: player.blocks,
})));
console.log("\nTOP 5 GOALKEEPERS");
console.table(goalkeepers.map((player) => ({
  player: player.playerName,
  team: player.teamName,
  rating: player.averageRating.toFixed(2),
  saves: player.saves,
  cleanSheets: player.cleanSheets,
  goalsPrevented: player.goalsPrevented,
  goalsConceded: player.goalsConceded,
})));
console.log("\nTEAM OF THE SEASON");
console.table(teamOfSeason);
console.log(`\nSeason results written to ${OUTPUT}`);
console.log(`Player usage stats written to ${PLAYER_STATS_OUTPUT}`);
