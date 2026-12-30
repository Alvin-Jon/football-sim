import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { COMPETITION_TEAMS } from "../db/teams/index.js";
import { loadTeamRoster, selectMatchTeam, type TeamRoster } from "../db/teams/team-squad.service.js";
import { PositionInfluenceService } from "../modules/football-simulation/services/position-influence.service.js";
import { PlayerConditioningService, type PlayerConditioningUpdate } from "../modules/football-simulation/services/player-conditioning.service.js";
import { createPlayerStatistics, createTeamStatistics } from "../modules/football-simulation/types/statistics.types.js";
import type { Player, PlayerPosition } from "../modules/football-simulation/types/player.types.js";
import type { PlayerMatchStatistics, TeamMatchStatistics } from "../modules/football-simulation/types/statistics.types.js";
import type { Team } from "../modules/football-simulation/types/team.types.js";
import { runFixtures, type MatchResult } from "./helpers/run-fixtures.js";

const BASE_SEED = Number(process.argv[2] ?? 1);
const WORKERS = Number(process.env.WORKERS ?? 4);
const OUTPUT = resolve(process.argv[3] ?? "horizon-cup-results.json");
const SEASON_INPUT = resolve(process.argv[4] ?? "season-results.json");
const BATCH_SIZE = 4;

if (!Number.isInteger(BASE_SEED) || BASE_SEED < 0) {
  throw new Error("Cup seed must be a non-negative integer");
}
if (!Number.isInteger(WORKERS) || WORKERS < 1) {
  throw new Error("WORKERS must be a positive integer");
}

interface LeagueStanding {
  teamId: string;
  teamName: string;
  played: number;
  points: number;
  goalDifference: number;
  goalsFor: number;
}

interface LeagueResults {
  standings: LeagueStanding[];
  playerConditioningByPlayer?: Record<string, PlayerConditioningUpdate>;
}

const league = JSON.parse(
  readFileSync(SEASON_INPUT, "utf8"),
) as LeagueResults;
const teamsById = new Map(COMPETITION_TEAMS.map((team) => [team.id, team]));
const teamRosters = new Map<string, TeamRoster>(
  COMPETITION_TEAMS.map((team) => [team.id, loadTeamRoster(team)]),
);
if (league.playerConditioningByPlayer) {
  PlayerConditioningService.applyUpdates(
    [...teamRosters.values()].flatMap((roster) => roster.players),
    league.playerConditioningByPlayer,
  );
}
const orderedTeams = league.standings.map((standing) => {
  const team = teamsById.get(standing.teamId);
  if (!team) {
    throw new Error(`League standings contain unknown team ${standing.teamId}`);
  }
  return team;
});

if (
  orderedTeams.length !== COMPETITION_TEAMS.length ||
  new Set(orderedTeams.map((team) => team.id)).size !== COMPETITION_TEAMS.length
) {
  throw new Error("League standings must contain every competition team exactly once");
}

interface CupFixture {
  id: string;
  home: (typeof COMPETITION_TEAMS)[number];
  away: (typeof COMPETITION_TEAMS)[number];
}

interface ShootoutKick {
  teamId: string;
  teamName: string;
  takerId: string;
  takerName: string;
  outcome: "SCORED" | "SAVED" | "MISSED";
}

interface ShootoutResult {
  homeScore: number;
  awayScore: number;
  winnerId: string;
  kicks: ShootoutKick[];
}

interface CupMatchRecord {
  round: string;
  fixtureId: string;
  homeTeamId: string;
  homeTeam: string;
  awayTeamId: string;
  awayTeam: string;
  score: string;
  homeGoals: number;
  awayGoals: number;
  refereePersonality: string;
  winnerId: string;
  winner: string;
  shootout?: ShootoutResult;
  events: MatchResult["events"];
  statistics: {
    home: MatchResult["statistics"]["home"];
    away: MatchResult["statistics"]["away"];
  };
}

interface CupPlayerReport {
  playerId: string;
  playerName: string;
  teamId: string;
  teamName: string;
  position: PlayerPosition;
  role: string;
  appearances: number;
  averageRating: number;
  ratingSum: number;
  ratingCount: number;
  cleanSheets: number;
  statistics: PlayerMatchStatistics;
}

interface CupTeamReport {
  teamId: string;
  teamName: string;
  played: number;
  wins: number;
  losses: number;
  shootoutWins: number;
  goalsFor: number;
  goalsAgainst: number;
  statistics: TeamMatchStatistics;
}

const players = new Map<string, CupPlayerReport>();
const teamReports = new Map<string, CupTeamReport>();
const matchRecords: CupMatchRecord[] = [];

for (const team of COMPETITION_TEAMS) {
  teamReports.set(team.id, {
    teamId: team.id,
    teamName: team.name,
    played: 0,
    wins: 0,
    losses: 0,
    shootoutWins: 0,
    goalsFor: 0,
    goalsAgainst: 0,
    statistics: createTeamStatistics(),
  });
  const roster = teamRosters.get(team.id);
  if (!roster) throw new Error(`Missing roster for ${team.name}`);
  for (const player of roster.players) {
    players.set(player.id, {
      playerId: player.id,
      playerName: player.name,
      teamId: team.id,
      teamName: team.name,
      position: player.position,
      role: player.position === "GK"
        ? "GOALKEEPER"
        : PositionInfluenceService.getRole(player.position),
      appearances: 0,
      averageRating: 0,
      ratingSum: 0,
      ratingCount: 0,
      cleanSheets: 0,
      statistics: createPlayerStatistics(),
    });
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function accumulate(target: object, source: object): void {
  const targetRecord = target as Record<string, unknown>;
  const sourceRecord = source as Record<string, unknown>;
  for (const [key, value] of Object.entries(sourceRecord)) {
    const current = targetRecord[key];
    if (typeof value === "number") {
      targetRecord[key] = key === "longestCarry" && typeof current === "number"
        ? Math.max(current, value)
        : (typeof current === "number" ? current : 0) + value;
    } else if (isRecord(value) && isRecord(current)) {
      accumulate(current, value);
    }
  }
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function takePenalty(
  team: (typeof COMPETITION_TEAMS)[number],
  defendingTeam: (typeof COMPETITION_TEAMS)[number],
  sentOff: Set<string>,
  kickNumber: number,
  random: () => number,
): ShootoutKick {
  const takers = team.players
    .filter((player) => player.position !== "GK" && !sentOff.has(player.id))
    .sort((a, b) =>
      (b.attributes.shooting + b.attributes.setPiece + b.attributes.composure) -
      (a.attributes.shooting + a.attributes.setPiece + a.attributes.composure),
    );
  const taker = takers[kickNumber % takers.length];
  const keeper = defendingTeam.players.find((player) => player.position === "GK");
  if (!taker || !keeper) {
    throw new Error(`Could not select shootout taker or goalkeeper for ${team.name}`);
  }

  const shooterSkill =
    (taker.attributes.shooting * 0.45 +
      taker.attributes.setPiece * 0.3 +
      taker.attributes.composure * 0.25) / 20;
  const keeperSkill =
    (keeper.attributes.reflexes * 0.45 +
      keeper.attributes.oneOnOnes * 0.3 +
      keeper.attributes.handling * 0.15 +
      keeper.attributes.positioning * 0.1) / 20;
  const scoreChance = Math.max(
    0.55,
    Math.min(0.9, 0.75 + (shooterSkill - keeperSkill) * 0.18),
  );
  const roll = random();
  const outcome = roll < scoreChance
    ? "SCORED"
    : roll < scoreChance + keeperSkill * 0.35
      ? "SAVED"
      : "MISSED";

  return {
    teamId: team.id,
    teamName: team.name,
    takerId: taker.id,
    takerName: taker.name,
    outcome,
  };
}

function resolveShootout(
  fixture: CupFixture,
  homeMatchTeam: Team,
  awayMatchTeam: Team,
  match: MatchResult,
  seed: number,
): ShootoutResult {
  const homeSentOff = new Set(
    match.sentOffPlayerIds.filter((id) =>
      homeMatchTeam.players.some((player) => player.id === id),
    ),
  );
  const awaySentOff = new Set(
    match.sentOffPlayerIds.filter((id) =>
      awayMatchTeam.players.some((player) => player.id === id),
    ),
  );
  const random = mulberry32(seed ^ 0xa5a5a5a5);
  const kicks: ShootoutKick[] = [];
  let homeScore = 0;
  let awayScore = 0;

  for (let kick = 0; kick < 5; kick++) {
    const home = takePenalty(homeMatchTeam, awayMatchTeam, homeSentOff, kick, random);
    const away = takePenalty(awayMatchTeam, homeMatchTeam, awaySentOff, kick, random);
    kicks.push(home, away);
    if (home.outcome === "SCORED") homeScore++;
    if (away.outcome === "SCORED") awayScore++;
  }

  for (let kick = 5; homeScore === awayScore; kick++) {
    const home = takePenalty(homeMatchTeam, awayMatchTeam, homeSentOff, kick, random);
    const away = takePenalty(awayMatchTeam, homeMatchTeam, awaySentOff, kick, random);
    kicks.push(home, away);
    if (home.outcome === "SCORED") homeScore++;
    if (away.outcome === "SCORED") awayScore++;
  }

  return {
    homeScore,
    awayScore,
    winnerId: homeScore > awayScore ? fixture.home.id : fixture.away.id,
    kicks,
  };
}

function updateReports(
  fixture: CupFixture,
  homeMatchTeam: Team,
  awayMatchTeam: Team,
  result: MatchResult,
  homeGoals: number,
  awayGoals: number,
  winnerId: string,
  shootout?: ShootoutResult,
): void {
  const home = teamReports.get(fixture.home.id);
  const away = teamReports.get(fixture.away.id);
  if (!home || !away) throw new Error("Missing team report");

  for (const [report, teamStats, goalsFor, goalsAgainst] of [
    [home, result.statistics.home, homeGoals, awayGoals],
    [away, result.statistics.away, awayGoals, homeGoals],
  ] as const) {
    report.played++;
    report.goalsFor += goalsFor;
    report.goalsAgainst += goalsAgainst;
    if (report.teamId === winnerId) report.wins++;
    else report.losses++;
    if (shootout && report.teamId === winnerId) report.shootoutWins++;
    accumulate(report.statistics, teamStats);
  }

  for (const team of [homeMatchTeam, awayMatchTeam]) {
    const conceded = team.id === fixture.home.id ? awayGoals : homeGoals;
    for (const player of team.players) {
      const report = players.get(player.id);
      const stats = result.statistics.players[player.id];
      if (!report || !stats) continue;
      report.appearances++;
      accumulate(report.statistics, stats);
      if (player.position === "GK" && conceded === 0) report.cleanSheets++;
    }
  }

  for (const rating of result.ratings) {
    const report = players.get(rating.playerId);
    if (!report) continue;
    report.ratingSum += rating.rating;
    report.ratingCount++;
  }
}

async function playRound(
  round: string,
  fixtures: CupFixture[],
  firstMatchNumber: number,
): Promise<Map<string, CupMatchRecord>> {
  const winners = new Map<string, CupMatchRecord>();
  if (firstMatchNumber > 1) {
    const participants = new Map(
      fixtures.flatMap((fixture) => [
        [fixture.home.id, teamRosters.get(fixture.home.id)!] as const,
        [fixture.away.id, teamRosters.get(fixture.away.id)!] as const,
      ]),
    );
    PlayerConditioningService.restConditioning(
      [...participants.values()].flatMap((roster) => roster.players),
    );
  }

  for (let offset = 0; offset < fixtures.length; offset += BATCH_SIZE) {
    const batch = fixtures.slice(offset, offset + BATCH_SIZE);
    const preparedBatch = batch.map((fixture) => {
      const homeRoster = teamRosters.get(fixture.home.id);
      const awayRoster = teamRosters.get(fixture.away.id);
      if (!homeRoster || !awayRoster) {
        throw new Error(`Missing roster for ${fixture.home.name} vs ${fixture.away.name}`);
      }
      return {
        fixture,
        home: selectMatchTeam(fixture.home, homeRoster),
        away: selectMatchTeam(fixture.away, awayRoster),
      };
    });
    const jobs = preparedBatch.map(({ fixture, home, away }, index) => {
      const matchNumber = firstMatchNumber + offset + index;
      return {
        matchId: `horizon-${BASE_SEED}-${matchNumber}`,
        seed: BASE_SEED + matchNumber * 1009,
        home,
        away,
        neutralVenue: true,
      };
    });
    const results = await runFixtures(jobs, { workers: WORKERS });

    for (let index = 0; index < batch.length; index++) {
      const prepared = preparedBatch[index]!;
      const { fixture, home: homeMatchTeam, away: awayMatchTeam } = prepared;
      const result = results[index]!;
      const homeRoster = teamRosters.get(fixture.home.id);
      const awayRoster = teamRosters.get(fixture.away.id);
      if (!homeRoster || !awayRoster) {
        throw new Error(`Missing roster for ${fixture.home.name} vs ${fixture.away.name}`);
      }
      PlayerConditioningService.applyUpdates(
        [...homeRoster.players, ...awayRoster.players],
        result.conditioningByPlayer,
      );
      const homeGoals = result.statistics.home.goals;
      const awayGoals = result.statistics.away.goals;
      let shootout: ShootoutResult | undefined;
      let winnerId: string;

      if (homeGoals === awayGoals) {
        shootout = resolveShootout(
          fixture,
          homeMatchTeam,
          awayMatchTeam,
          result,
          BASE_SEED + (firstMatchNumber + offset + index) * 1009,
        );
        winnerId = shootout.winnerId;
      } else {
        winnerId = homeGoals > awayGoals ? fixture.home.id : fixture.away.id;
      }

      updateReports(
        fixture,
        homeMatchTeam,
        awayMatchTeam,
        result,
        homeGoals,
        awayGoals,
        winnerId,
        shootout,
      );

      const winner = teamsById.get(winnerId);
      if (!winner) throw new Error(`Unknown winner team ${winnerId}`);
      const record: CupMatchRecord = {
        round,
        fixtureId: fixture.id,
        homeTeamId: fixture.home.id,
        homeTeam: fixture.home.name,
        awayTeamId: fixture.away.id,
        awayTeam: fixture.away.name,
        score: `${homeGoals}-${awayGoals}`,
        homeGoals,
        awayGoals,
        refereePersonality: result.referee.personality,
        winnerId,
        winner: winner.name,
        ...(shootout && { shootout }),
        events: result.events,
        statistics: {
          home: result.statistics.home,
          away: result.statistics.away,
        },
      };
      matchRecords.push(record);
      winners.set(fixture.id, record);
      console.log(
        `${round} ${fixture.id}: ${fixture.home.name} ${homeGoals}-${awayGoals} ${fixture.away.name}` +
          (shootout
            ? ` (pens ${shootout.homeScore}-${shootout.awayScore})`
            : "") +
          ` | referee ${result.referee.personality}`,
      );
    }
  }

  return winners;
}

function fixture(id: string, home: (typeof COMPETITION_TEAMS)[number], away: (typeof COMPETITION_TEAMS)[number]): CupFixture {
  return { id, home, away };
}

const startedAt = Date.now();
let nextMatchNumber = 1;
const preliminaryFixtures = [
  fixture("P1", orderedTeams[13]!, orderedTeams[18]!),
  fixture("P2", orderedTeams[14]!, orderedTeams[17]!),
  fixture("P3", orderedTeams[15]!, orderedTeams[16]!),
];

console.log(`Horizon Cup: ${COMPETITION_TEAMS.length} teams, ${WORKERS} workers`);
const preliminary = await playRound("PRELIMINARY", preliminaryFixtures, nextMatchNumber);
nextMatchNumber += preliminaryFixtures.length;

const getWinner = (round: Map<string, CupMatchRecord>, id: string) => {
  const record = round.get(id);
  const team = record && teamsById.get(record.winnerId);
  if (!team) throw new Error(`Missing winner for tie ${id}`);
  return team;
};

const round16Fixtures = [
  fixture("R16-1", orderedTeams[0]!, getWinner(preliminary, "P3")),
  fixture("R16-2", orderedTeams[7]!, orderedTeams[8]!),
  fixture("R16-3", orderedTeams[4]!, orderedTeams[11]!),
  fixture("R16-4", orderedTeams[3]!, orderedTeams[12]!),
  fixture("R16-5", orderedTeams[5]!, orderedTeams[10]!),
  fixture("R16-6", orderedTeams[2]!, getWinner(preliminary, "P1")),
  fixture("R16-7", orderedTeams[6]!, orderedTeams[9]!),
  fixture("R16-8", orderedTeams[1]!, getWinner(preliminary, "P2")),
];
const round16 = await playRound("ROUND_OF_16", round16Fixtures, nextMatchNumber);
nextMatchNumber += round16Fixtures.length;

const quarterFixtures = Array.from({ length: 4 }, (_, index) =>
  fixture(
    `QF-${index + 1}`,
    getWinner(round16, `R16-${index * 2 + 1}`),
    getWinner(round16, `R16-${index * 2 + 2}`),
  ),
);
const quarterfinals = await playRound("QUARTER_FINAL", quarterFixtures, nextMatchNumber);
nextMatchNumber += quarterFixtures.length;

const semiFixtures = [
  fixture("SF-1", getWinner(quarterfinals, "QF-1"), getWinner(quarterfinals, "QF-2")),
  fixture("SF-2", getWinner(quarterfinals, "QF-3"), getWinner(quarterfinals, "QF-4")),
];
const semifinals = await playRound("SEMI_FINAL", semiFixtures, nextMatchNumber);
nextMatchNumber += semiFixtures.length;

const finalFixture = fixture(
  "FINAL",
  getWinner(semifinals, "SF-1"),
  getWinner(semifinals, "SF-2"),
);
const finalRound = await playRound("FINAL", [finalFixture], nextMatchNumber);
const champion = getWinner(finalRound, "FINAL");

for (const report of players.values()) {
  report.averageRating = report.ratingCount === 0
    ? 0
    : report.ratingSum / report.ratingCount;
}

const playedPlayers = [...players.values()].filter((player) => player.appearances > 0);
const topPlayers = [...playedPlayers].sort((a, b) =>
  b.averageRating - a.averageRating ||
  b.statistics.goals - a.statistics.goals,
).slice(0, 10);
const topGoalscorers = [...playedPlayers].sort((a, b) =>
  b.statistics.goals - a.statistics.goals ||
  b.averageRating - a.averageRating,
).slice(0, 10);
const topAssists = [...playedPlayers].sort((a, b) =>
  b.statistics.assists - a.statistics.assists ||
  b.averageRating - a.averageRating,
).slice(0, 10);
const bestDefenders = playedPlayers.filter((player) =>
  ["CENTRE_BACK", "FULL_BACK", "DEFENSIVE_MID"].includes(player.role),
).sort((a, b) =>
  b.averageRating - a.averageRating ||
  b.statistics.tacklesWon - a.statistics.tacklesWon,
).slice(0, 5);
const bestGoalkeepers = playedPlayers.filter((player) =>
  player.position === "GK",
).sort((a, b) =>
  b.averageRating - a.averageRating ||
  b.cleanSheets - a.cleanSheets ||
  b.statistics.saves - a.statistics.saves,
).slice(0, 5);

const teamOfTournament: Array<{
  position: PlayerPosition;
  playerId: string;
  playerName: string;
  teamName: string;
  averageRating: number;
}> = [];
const selected = new Set<string>();
const rankedPlayers = [...playedPlayers].sort((a, b) =>
  b.averageRating - a.averageRating ||
  b.statistics.goals - a.statistics.goals ||
  a.playerName.localeCompare(b.playerName),
);
for (const position of [
  "GK", "LB", "CB", "CB", "RB", "CM", "CM", "CM", "LW", "ST", "RW",
] as const) {
  const report = rankedPlayers.find((player) =>
    player.position === position && !selected.has(player.playerId),
  );
  if (!report) continue;
  selected.add(report.playerId);
  teamOfTournament.push({
    position,
    playerId: report.playerId,
    playerName: report.playerName,
    teamName: report.teamName,
    averageRating: Number(report.averageRating.toFixed(2)),
  });
}

const results = {
  competition: "Horizon Cup",
  seed: BASE_SEED,
  teams: COMPETITION_TEAMS.length,
  matches: matchRecords.length,
  champion: { teamId: champion.id, teamName: champion.name },
  durationSeconds: Number(((Date.now() - startedAt) / 1000).toFixed(1)),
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
  matchesByRound: {
    preliminary: matchRecords.filter((match) => match.round === "PRELIMINARY"),
    roundOf16: matchRecords.filter((match) => match.round === "ROUND_OF_16"),
    quarterFinals: matchRecords.filter((match) => match.round === "QUARTER_FINAL"),
    semiFinals: matchRecords.filter((match) => match.round === "SEMI_FINAL"),
    final: matchRecords.filter((match) => match.round === "FINAL"),
  },
  teamStatistics: [...teamReports.values()],
  playerStatistics: playedPlayers,
  awards: {
    topPlayers,
    topGoalscorers,
    topAssists,
    bestDefenders,
    bestGoalkeepers,
    teamOfTournament,
  },
};

writeFileSync(OUTPUT, JSON.stringify(results, null, 2));
console.log(`\nHorizon Cup champion: ${champion.name}`);
console.log(`Played ${matchRecords.length} matches. Results written to ${OUTPUT}`);
console.log("\nTEAM OF THE TOURNAMENT");
console.table(teamOfTournament);
console.log("\nTOP GOALSCORERS");
console.table(topGoalscorers.map((player) => ({
  player: player.playerName,
  team: player.teamName,
  goals: player.statistics.goals,
  assists: player.statistics.assists,
})));
