import { MatchInitializationService } from "../modules/football-simulation/services/match-initialization.service.js";
import { MatchEngineService } from "../modules/football-simulation/services/match-engine.service.js";
import { PositionInfluenceService } from "../modules/football-simulation/services/position-influence.service.js";
import { MatchStatisticsService } from "../modules/football-simulation/services/match-statistics.service.js";
import {
  DUEL_KINDS,
  PASS_FAILURE_REASONS,
  PASS_KINDS,
  KEEPER_SHOT_OUTCOMES,
  PREDICTION_BUCKETS,
  SHOT_DISTANCE_BANDS,
  XG_BUCKETS,
  XGOT_BUCKETS,
} from "../modules/football-simulation/types/statistics.types.js";
import type {
  CarrierDuelStats,
  DuelKind,
  DuelBreakdown,
  PassFailureReason,
  PassKind,
} from "../modules/football-simulation/types/statistics.types.js";
import { BAYVIEW, MANFIELD, CHELSEA, MANCHESTER_CITY } from "../db/teams/index.js";

const MATCHES = Number(process.argv[2] ?? 3);
const BASE_SEED = Number(process.argv[3] ?? 1);
const SWAP = process.argv[4] === "swap";

const TICK_RATE = 20;

type Match = ReturnType<typeof MatchInitializationService.initialize>;

// Small seeded random number generator so a run can be repeated exactly.
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Totals {
  players: number;
  passesAttempted: number;
  passesCompleted: number;
  shots: number;
  xg: number;
  goals: number;
  tacklesAttempted: number;
  tacklesWon: number;
  tacklesLoose: number;
  tacklesBeaten: number;
  interceptions: number;
  kinds: Record<PassKind, { attempted: number; completed: number }>;
  duels: Record<DuelKind, CarrierDuelStats>;
  carries: number;
  carryDistance: number;
  longCarries: number;
  veryLongCarries: number;
  longestCarry: number;
  dribblesAttempted: number;
  dribblesWon: number;
  heavyTouches: number;
  blocks: number;
  foulsCommitted: number;
  foulsSuffered: number;
  yellowCards: number;
  redCards: number;
  penaltiesAwarded: number;
  penaltiesConceded: number;
  penaltyAttempts: number;
  penaltiesScored: number;
  penaltiesSaved: number;
  penaltiesMissed: number;
  penaltiesBlocked: number;
  penaltiesFailed: number;
}

const emptyKinds = () => ({
  SHORT: { attempted: 0, completed: 0 },
  THROUGH: { attempted: 0, completed: 0 },
  LONG: { attempted: 0, completed: 0 },
  CROSS: { attempted: 0, completed: 0 },
});

const emptyDuels = (): Record<DuelKind, CarrierDuelStats> => ({
  TAKE_ON: { faced: 0, kept: 0, dispossessed: 0, loose: 0 },
  SHIELD: { faced: 0, kept: 0, dispossessed: 0, loose: 0 },
});

const empty = (): Totals => ({
  players: 0,
  passesAttempted: 0,
  passesCompleted: 0,
  shots: 0,
  xg: 0,
  goals: 0,
  tacklesAttempted: 0,
  tacklesWon: 0,
  tacklesLoose: 0,
  tacklesBeaten: 0,
  interceptions: 0,
  kinds: emptyKinds(),
  duels: emptyDuels(),
  carries: 0,
  carryDistance: 0,
  longCarries: 0,
  veryLongCarries: 0,
  longestCarry: 0,
  dribblesAttempted: 0,
  dribblesWon: 0,
  heavyTouches: 0,
  blocks:0,
  foulsCommitted: 0,
  foulsSuffered: 0,
  yellowCards: 0,
  redCards: 0,
  penaltiesAwarded: 0,
  penaltiesConceded: 0,
  penaltyAttempts: 0,
  penaltiesScored: 0,
  penaltiesSaved: 0,
  penaltiesMissed: 0,
  penaltiesBlocked: 0,
  penaltiesFailed: 0,
});

const pct = (part: number, whole: number): string =>
  whole === 0 ? "-" : `${Math.round((part / whole) * 100)}%`;

const sumDuels = (breakdown: DuelBreakdown): CarrierDuelStats => {
  const total = { faced: 0, kept: 0, dispossessed: 0, loose: 0 };
  for (const kind of DUEL_KINDS) {
    total.faced += breakdown[kind].faced;
    total.kept += breakdown[kind].kept;
    total.dispossessed += breakdown[kind].dispossessed;
    total.loose += breakdown[kind].loose;
  }
  return total;
};

const byRole = new Map<string, Totals>();
const matchRows: Record<string, number | string>[] = [];

// Whole-run totals (every outfield player, both teams).
const overall = empty();

// Team-level pass mix and failure causes (keeper passes included).
interface PassMixEntry {
  attempted: number;
  completed: number;
  failures: Record<PassFailureReason, number>;
}

const passMix = Object.fromEntries(
  PASS_KINDS.map((kind) => [
    kind,
    {
      attempted: 0,
      completed: 0,
      failures: Object.fromEntries(
        PASS_FAILURE_REASONS.map((reason) => [reason, 0]),
      ),
    },
  ]),
) as Record<PassKind, PassMixEntry>;

// Totals per side (home / away), to compare tactics head to head.
interface SideTotals {
  label: string;
  matches: number;
  possessionSeconds: number;
  kinds: Record<PassKind, { attempted: number; completed: number }>;
  interceptionsMade: number;
  tackles: number;
  shots: number;
  xg: number;
  penaltyXg: number;
  goals: number;
  dribblesAttempted: number;
  dribblesWon: number;
}

const emptySide = (): SideTotals => ({
  label: "",
  matches: 0,
  possessionSeconds: 0,
  kinds: emptyKinds(),
  interceptionsMade: 0,
  tackles: 0,
  shots: 0,
  xg: 0,
  penaltyXg: 0,
  goals: 0,
  dribblesAttempted: 0,
  dribblesWon: 0,
});

const sides = { home: emptySide(), away: emptySide() };

function collectSides(match: Match): void {
  for (const [key, team, stats] of [
    ["home", match.homeTeam, match.statistics.home],
    ["away", match.awayTeam, match.statistics.away],
  ] as const) {
    const side = sides[key];

    side.label = `${team.name} (${team.tactics.style} / ${team.tactics.mentality})`;
    side.matches++;
    side.possessionSeconds += stats.possessionSeconds;
    side.interceptionsMade += stats.interceptions;
    side.tackles += stats.tacklesAttempted;
    side.shots += stats.shots;
    side.xg += stats.xg;
    side.penaltyXg += stats.penaltyXg;
    side.goals += stats.goals;

    for (const player of team.players) {
      const playerStats = match.statistics.players[player.id];
      if (!playerStats) continue;
      side.dribblesAttempted += playerStats.dribblesAttempted;
      side.dribblesWon += playerStats.dribblesWon;
    }

    for (const kind of PASS_KINDS) {
      side.kinds[kind].attempted += stats.passBreakdown[kind].attempted;
      side.kinds[kind].completed += stats.passBreakdown[kind].completed;
    }
  }
}

// Shots, shots on target and goals by distance from goal.
const shotBands = Object.fromEntries(
  SHOT_DISTANCE_BANDS.map((band) => [
    band,
    { shots: 0, onTarget: 0, goals: 0 },
  ]),
) as Record<
  (typeof SHOT_DISTANCE_BANDS)[number],
  { shots: number; onTarget: number; goals: number }
>;

function collectShotBands(match: Match): void {
  for (const team of [match.statistics.home, match.statistics.away]) {
    for (const band of SHOT_DISTANCE_BANDS) {
      shotBands[band].shots += team.shotsByDistance[band].shots;
      shotBands[band].onTarget += team.shotsByDistance[band].onTarget;
      shotBands[band].goals += team.shotsByDistance[band].goals;
    }
  }
}

const xgCalibration = Object.fromEntries(
  XG_BUCKETS.map((bucket) => [
    bucket,
    { shots: 0, goals: 0, xgSum: 0 },
  ]),
) as Record<string, { shots: number; goals: number; xgSum: number }>;

function collectXgCalibration(match: Match): void {
  for (const team of [match.statistics.home, match.statistics.away]) {
    for (const bucket of XG_BUCKETS) {
      const totals = xgCalibration[bucket];
      const stats = team.shotsByXg[bucket];
      if (!totals || !stats) {
        throw new Error(`Missing xG calibration bucket: ${bucket}`);
      }
      totals.shots += stats.shots;
      totals.goals += stats.goals;
      totals.xgSum += stats.xgSum;
    }
  }
}

// What keepers did with shots that ended as a save or a goal.
const keeperTotals = Object.fromEntries(
  KEEPER_SHOT_OUTCOMES.map((outcome) => [outcome, 0]),
) as Record<(typeof KEEPER_SHOT_OUTCOMES)[number], number>;
const keeperGapTotals = Object.fromEntries(
  KEEPER_SHOT_OUTCOMES.map((outcome) => [outcome, 0]),
) as Record<(typeof KEEPER_SHOT_OUTCOMES)[number], number>;
const keeperOutTotals = Object.fromEntries(
  KEEPER_SHOT_OUTCOMES.map((outcome) => [outcome, 0]),
) as Record<(typeof KEEPER_SHOT_OUTCOMES)[number], number>;
const shotDistanceTotals = Object.fromEntries(
  KEEPER_SHOT_OUTCOMES.map((outcome) => [outcome, 0]),
) as Record<(typeof KEEPER_SHOT_OUTCOMES)[number], number>;
let keeperRolls = 0;
let keeperRollChanceSum = 0;
const xgotCalibration = Object.fromEntries(
  XGOT_BUCKETS.map((bucket) => [
    bucket,
    { shots: 0, goals: 0, xgotSum: 0 },
  ]),
) as Record<string, { shots: number; goals: number; xgotSum: number }>;

interface KeeperReport {
  playerId: string;
  playerName: string;
  teamName: string;
  appearances: number;
  shotsOnTargetFaced: number;
  xgotFaced: number;
  goalsConceded: number;
  goalsPrevented: number;
  shotsOnTargetSaved: number;
  bigChancesFaced: number;
  bigSaves: number;
  keeperOutAtShotSum: number;
  keeperOutAtShotCount: number;
  penaltyShotsOnTargetFaced: number;
  penaltyXgotFaced: number;
  penaltyGoalsConceded: number;
  penaltyGoalsPrevented: number;
}

const keeperReports = new Map<string, KeeperReport>();

function collectKeeper(match: Match): void {
  for (const team of [match.statistics.home, match.statistics.away]) {
    for (const outcome of KEEPER_SHOT_OUTCOMES) {
      keeperTotals[outcome] += team.keeperShots[outcome];
      keeperGapTotals[outcome] += team.keeperGapSum[outcome];
      keeperOutTotals[outcome] += team.keeperOutSum[outcome];
      shotDistanceTotals[outcome] += team.shotDistanceSum[outcome];
    }
    keeperRolls += team.saveRolls;
    keeperRollChanceSum += team.saveRollChanceSum;
    for (const bucket of XGOT_BUCKETS) {
      const totals = xgotCalibration[bucket];
      const stats = team.shotsByXgot[bucket];
      if (!totals || !stats) {
        throw new Error(`Missing xGOT calibration bucket: ${bucket}`);
      }
      totals.shots += stats.shots;
      totals.goals += stats.goals;
      totals.xgotSum += stats.xgotSum;
    }
  }

  for (const team of [match.homeTeam, match.awayTeam]) {
    const goalkeeper = team.players.find((player) => player.position === "GK");
    if (!goalkeeper) continue;
    const stats = match.statistics.players[goalkeeper.id];
    if (!stats) continue;

    const report = keeperReports.get(goalkeeper.id) ?? {
      playerId: goalkeeper.id,
      playerName: goalkeeper.name,
      teamName: team.name,
      appearances: 0,
      shotsOnTargetFaced: 0,
      xgotFaced: 0,
      goalsConceded: 0,
      goalsPrevented: 0,
      shotsOnTargetSaved: 0,
      bigChancesFaced: 0,
      bigSaves: 0,
      keeperOutAtShotSum: 0,
      keeperOutAtShotCount: 0,
      penaltyShotsOnTargetFaced: 0,
      penaltyXgotFaced: 0,
      penaltyGoalsConceded: 0,
      penaltyGoalsPrevented: 0,
    };
    report.appearances++;
    report.shotsOnTargetFaced += stats.shotsOnTargetFaced;
    report.xgotFaced += stats.xgotFaced;
    report.goalsConceded += stats.goalsConceded;
    report.goalsPrevented += stats.goalsPrevented;
    report.shotsOnTargetSaved += stats.shotsOnTargetSaved;
    report.bigChancesFaced += stats.bigChancesFaced;
    report.bigSaves += stats.bigSaves;
    report.keeperOutAtShotSum += stats.keeperOutAtShotSum;
    report.keeperOutAtShotCount += stats.keeperOutAtShotCount;
    report.penaltyShotsOnTargetFaced += stats.penaltyShotsOnTargetFaced;
    report.penaltyXgotFaced += stats.penaltyXgotFaced;
    report.penaltyGoalsConceded += stats.penaltyGoalsConceded;
    report.penaltyGoalsPrevented += stats.penaltyGoalsPrevented;
    keeperReports.set(goalkeeper.id, report);
  }
}

// Predicted vs actual completion, bucketed by predicted probability.
const calibration = Object.fromEntries(
  PREDICTION_BUCKETS.map((bucket) => [
    bucket,
    {
      attempted: 0,
      completed: 0,
      predictedSum: 0,
      failures: Object.fromEntries(
        PASS_FAILURE_REASONS.map((reason) => [reason, 0]),
      ),
    },
  ]),
) as Record<
  (typeof PREDICTION_BUCKETS)[number],
  {
    attempted: number;
    completed: number;
    predictedSum: number;
    failures: Record<PassFailureReason, number>;
  }
>;

function collectPassMix(match: Match): void {
  for (const team of [match.statistics.home, match.statistics.away]) {
    for (const bucket of PREDICTION_BUCKETS) {
      calibration[bucket].attempted += team.passCalibration[bucket].attempted;
      calibration[bucket].completed += team.passCalibration[bucket].completed;
      calibration[bucket].predictedSum +=
        team.passCalibration[bucket].predictedSum;

      for (const reason of PASS_FAILURE_REASONS) {
        calibration[bucket].failures[reason] +=
          team.passCalibration[bucket].failures[reason];
      }
    }

    for (const kind of PASS_KINDS) {
      const entry = passMix[kind];
      entry.attempted += team.passBreakdown[kind].attempted;
      entry.completed += team.passBreakdown[kind].completed;

      for (const reason of PASS_FAILURE_REASONS) {
        entry.failures[reason] += team.passFailures[kind][reason];
      }
    }
  }
}

// Override a side's tactics from the environment, e.g.
//   HOME_STYLE=TIKI_TAKA AWAY_STYLE=DIRECT npm run simulate-h -- 10 1
// (also HOME_MENTALITY / AWAY_MENTALITY).
function withTactics<T extends typeof BAYVIEW>(
  team: T,
  prefix: "HOME" | "AWAY",
): T {
  const style = process.env[`${prefix}_STYLE`];
  const mentality = process.env[`${prefix}_MENTALITY`];

  if (!style && !mentality) return team;

  return {
    ...team,
    tactics: {
      ...team.tactics,
      ...(style && { style: style as T["tactics"]["style"] }),
      ...(mentality && { mentality: mentality as T["tactics"]["mentality"] }),
    },
  };
}

function playMatch(index: number): Match {
  const engine = new MatchEngineService(
    TICK_RATE,
    mulberry32(BASE_SEED + index),
  );

  let match = MatchInitializationService.initialize(
    `headless-${index}`,
    withTactics(SWAP ? CHELSEA : BAYVIEW, "HOME"),
    withTactics(SWAP ? BAYVIEW : MANCHESTER_CITY, "AWAY"),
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

  return engine.finishMatch(match);
}

function add(totals: Totals, stats: Match["statistics"]["players"][string]): void {
  totals.players++;
  totals.passesAttempted += stats.passesAttempted;
  totals.passesCompleted += stats.passesCompleted;
  totals.shots += stats.shots;
  totals.xg += stats.xg;
  totals.goals += stats.goals;
  totals.tacklesAttempted += stats.tacklesAttempted;
  totals.tacklesWon += stats.tacklesWon;
  totals.tacklesLoose += stats.tacklesLoose;
  totals.tacklesBeaten += stats.tacklesBeaten;  
  totals.interceptions += stats.interceptions;
  totals.carries += stats.carries;
  totals.carryDistance += stats.carryDistance;
  totals.longCarries += stats.longCarries;
  totals.veryLongCarries += stats.veryLongCarries;
  totals.longestCarry = Math.max(totals.longestCarry, stats.longestCarry);
  totals.dribblesAttempted += stats.dribblesAttempted;
  totals.dribblesWon += stats.dribblesWon;
  totals.heavyTouches += stats.heavyTouches;
  totals.blocks += stats.blocks;
  totals.foulsCommitted += stats.foulsCommitted;
  totals.foulsSuffered += stats.foulsSuffered;
  totals.yellowCards += stats.yellowCards;
  totals.redCards += stats.redCards;
  totals.penaltiesAwarded += stats.penaltiesAwarded;
  totals.penaltiesConceded += stats.penaltiesConceded;
  totals.penaltyAttempts += stats.penaltyAttempts;
  totals.penaltiesScored += stats.penaltiesScored;
  totals.penaltiesSaved += stats.penaltiesSaved;
  totals.penaltiesMissed += stats.penaltiesMissed;
  totals.penaltiesBlocked += stats.penaltiesBlocked;
  totals.penaltiesFailed += stats.penaltiesFailed;

  for (const kind of PASS_KINDS) {
    const typed = MatchStatisticsService.getPassTypeStats(stats, kind);
    totals.kinds[kind].attempted += typed.attempted;
    totals.kinds[kind].completed += typed.completed;
  }

  for (const kind of DUEL_KINDS) {
    const duel = stats.duelBreakdown[kind];
    totals.duels[kind].faced += duel.faced;
    totals.duels[kind].kept += duel.kept;
    totals.duels[kind].dispossessed += duel.dispossessed;
    totals.duels[kind].loose += duel.loose;
  }
}

function collect(match: Match): void {
  for (const team of [match.homeTeam, match.awayTeam]) {
    for (const player of team.players) {
      if (player.position === "GK") continue;

      const stats = match.statistics.players[player.id];
      if (!stats) continue;

      const role = PositionInfluenceService.getRole(player.position);
      const totals = byRole.get(role) ?? empty();

      add(totals, stats);
      add(overall, stats);

      byRole.set(role, totals);
    }
  }
}

for (let index = 0; index < MATCHES; index++) {
  const started = performance.now();
  const match = playMatch(index);
  const seconds = ((performance.now() - started) / 1000).toFixed(1);

  collect(match);
  collectPassMix(match);
  collectKeeper(match);
  collectSides(match);
  collectShotBands(match);
  collectXgCalibration(match);

  const { home, away } = match.statistics;
  const homeDuels = sumDuels(home.duelBreakdown);
  const awayDuels = sumDuels(away.duelBreakdown);
  const blocksBy = (team: Match["homeTeam"]): number =>
    team.players.reduce(
      (sum, player) => sum + (match.statistics.players[player.id]?.blocks ?? 0),
      0,
    );

  matchRows.push({
    match: index + 1,
    home: match.homeTeam.name,
    score: `${home.goals}-${away.goals}`,
    shots: `${home.shots}-${away.shots}`,
    onTarget: `${home.shotsOnTarget}-${away.shotsOnTarget}`,
    xG: `${home.xg.toFixed(2)}-${away.xg.toFixed(2)}`,
    passes: `${home.passesAttempted}-${away.passesAttempted}`,
    accuracy: `${pct(home.passesCompleted, home.passesAttempted)}-${pct(away.passesCompleted, away.passesAttempted)}`,
    interceptions: `${home.interceptions}-${away.interceptions}`,
    tackles: `${home.tacklesAttempted}-${away.tacklesAttempted}`,
    blocks: `${blocksBy(match.homeTeam)}-${blocksBy(match.awayTeam)}`,
    dribblesKept: `${homeDuels.kept}/${homeDuels.faced}-${awayDuels.kept}/${awayDuels.faced}`,
    saves: `${home.saves}-${away.saves}`,
    fouls: `${home.foulsCommitted}-${away.foulsCommitted}`,
    cards: `${home.yellowCards}Y/${home.redCards}R-${away.yellowCards}Y/${away.redCards}R`,
    penalties: `${home.penaltyAttempts}/${home.penaltiesScored}-${away.penaltyAttempts}/${away.penaltiesScored}`,
    seconds,
  });

  console.log(`match ${index + 1}/${MATCHES} done in ${seconds}s`);
}

console.log("\nPER MATCH (home-away)");
console.table(matchRows);

console.log("\nXG BY TEAM PER MATCH");
console.table(
  [sides.home, sides.away].map((side) => ({
    team: side.label,
    matches: side.matches,
    shots: side.shots,
    goals: side.goals,
    xG: side.xg.toFixed(2),
    "open-play xG": (side.xg - side.penaltyXg).toFixed(2),
    "penalty xG": side.penaltyXg.toFixed(2),
    "xG/match": (side.xg / Math.max(1, side.matches)).toFixed(2),
  })),
);

console.log("\nOPEN-PLAY XG CALIBRATION (by predicted probability)");
console.table(
  XG_BUCKETS.map((bucket) => {
    const stats = xgCalibration[bucket];
    if (!stats) throw new Error(`Missing xG calibration bucket: ${bucket}`);
    return {
      xG: bucket,
      shots: stats.shots,
      "mean predicted": stats.shots
        ? (stats.xgSum / stats.shots).toFixed(3)
        : "-",
      goals: stats.goals,
      "actual goal rate": pct(stats.goals, stats.shots),
    };
  }).filter((row) => row.shots > 0),
);

console.log("\nPER PLAYER, AVERAGED OVER ALL MATCHES (by position)");
console.table(
  [...byRole.entries()].map(([role, t]) => ({
    role,
    players: t.players,
    "passes/player": Math.round(t.passesAttempted / t.players),
    "pass %": pct(t.passesCompleted, t.passesAttempted),
    "shots/player": (t.shots / t.players).toFixed(1),
    "xG/player": (t.xg / t.players).toFixed(2),
    "goals/player": (t.goals / t.players).toFixed(2),
    "tackles/player": (t.tacklesAttempted / t.players).toFixed(1),
    "int/player": (t.interceptions / t.players).toFixed(1),
    "blocks/player": (t.blocks / t.players).toFixed(2),
    "fouls/player": `${(t.foulsCommitted / t.players).toFixed(1)}/${(t.foulsSuffered / t.players).toFixed(1)}`,
    "cards/player": `${(t.yellowCards / t.players).toFixed(2)}Y/${(t.redCards / t.players).toFixed(2)}R`,
    "penalties won/player": (t.penaltiesAwarded / t.players).toFixed(2),
    "PK attempts/player": (t.penaltyAttempts / t.players).toFixed(2),
    "PK goals/player": (t.penaltiesScored / t.players).toFixed(2),
  })),
);

console.log("\nPASSES BY TYPE, PER PLAYER PER MATCH: attempts (completion %)");
console.table(
  [...byRole.entries()].map(([role, t]) => {
    const row: Record<string, string> = { role };

    for (const kind of PASS_KINDS) {
      const { attempted, completed } = t.kinds[kind];
      row[kind] = `${(attempted / t.players).toFixed(1)} (${pct(completed, attempted)})`;
    }

    return row;
  }),
);

console.log("\nINTERCEPTIONS vs PASSING");
{
  const attempted = overall.passesAttempted;
  console.table([
    {
      "passes attempted": attempted,
      "completed %": pct(overall.passesCompleted, attempted),
      interceptions: overall.interceptions,
      "interceptions per 100 passes": attempted
        ? ((overall.interceptions / attempted) * 100).toFixed(1)
        : "-",
    },
  ]);
}

console.log(
  "\nTACKLES BY DEFENDER ROLE: per player per match, outcome split\n" +
    "(won = clean win, loose = ball knocked free, beaten = dribbler got past)",
);
console.table(
  [
    ...[...byRole.entries()].map(([role, t]) => [role, t] as const),
    ["ALL", overall] as const,
  ].map(([role, t]) => ({
    role,
    "tackles/player": (t.tacklesAttempted / Math.max(1, t.players)).toFixed(1),
    "won %": pct(t.tacklesWon, t.tacklesAttempted),
    "loose %": pct(t.tacklesLoose, t.tacklesAttempted),
    "beaten %": pct(t.tacklesBeaten, t.tacklesAttempted),
  })),
);

console.log(
  "\nDRIBBLE TAKE-ONS: resolved proximity attempts plus tackle/heavy-touch events\n" +
    "Proximity attempts abandoned by a pass, shot, or backing-off defender are omitted",
);
console.table(
  [
    ...[...byRole.entries()].map(([role, t]) => [role, t] as const),
    ["ALL", overall] as const,
  ].map(([role, t]) => ({
    role,
    attempts: t.dribblesAttempted,
    won: t.dribblesWon,
    "success %": pct(t.dribblesWon, t.dribblesAttempted),
    heavyTouches: t.heavyTouches,
  })),
);

console.log("\nDRIBBLE TAKE-ONS BY TEAM PER MATCH");
console.table(
  [sides.home, sides.away].map((side) => ({
    team: side.label,
    matches: side.matches,
    attempts: side.dribblesAttempted,
    "attempts/match": (
      side.dribblesAttempted / Math.max(1, side.matches)
    ).toFixed(1),
    wins: side.dribblesWon,
    "wins/match": (
      side.dribblesWon / Math.max(1, side.matches)
    ).toFixed(1),
  })),
);

console.log(
  "\nDRIBBLE DUELS, SEEN FROM THE CARRIER: faced per player per match,\n" +
    "kept = beat the tackler, lost = clean dispossession, loose = ball knocked free",
);
console.table(
  [
    ...[...byRole.entries()].map(([role, t]) => [role, t] as const),
    ["ALL", overall] as const,
  ].flatMap(([role, t]) =>
    DUEL_KINDS.map((kind) => {
      const d = t.duels[kind];
      return {
        role,
        mode: kind,
        "faced/player": (d.faced / Math.max(1, t.players)).toFixed(2),
        "kept %": pct(d.kept, d.faced),
        "lost %": pct(d.dispossessed, d.faced),
        "loose %": pct(d.loose, d.faced),
      };
    }),
  ),
);

console.log(
  "\nPASS MIX AND WHY PASSES FAIL (all passes incl. keepers)\n" +
    "share = of all attempts; failure columns = % of that type's attempts;\n" +
    "unresolved = replaced by another pass before anyone controlled it",
);
{
  const totalAttempts = PASS_KINDS.reduce(
    (sum, kind) => sum + passMix[kind].attempted,
    0,
  );

  console.table(
    PASS_KINDS.map((kind) => {
      const entry = passMix[kind];
      const failed = PASS_FAILURE_REASONS.reduce(
        (sum, reason) => sum + entry.failures[reason],
        0,
      );

      return {
        kind,
        attempts: entry.attempted,
        share: pct(entry.attempted, totalAttempts),
        "completed %": pct(entry.completed, entry.attempted),
        "in lane %": pct(entry.failures.IN_LANE, entry.attempted),
        "at receiver %": pct(entry.failures.WON_AT_RECEIVER, entry.attempted),
        "miscontrol %": pct(entry.failures.RECEIVER_MISCONTROL, entry.attempted),
        "untargeted %": pct(entry.failures.UNTARGETED, entry.attempted),
        "recollected %": pct(entry.failures.RECOLLECTED, entry.attempted),
        "out of play %": pct(entry.failures.OUT_OF_PLAY, entry.attempted),
        "unresolved %": pct(
          Math.max(0, entry.attempted - entry.completed - failed),
          entry.attempted,
        ),
      };
    }),
  );
}

console.log(
  "\nCALIBRATION: evaluator's predicted completion vs what happened\n" +
    "(open-play short/through/long passes only; gap = actual - predicted,\n" +
    "negative = the evaluator is too optimistic; failure columns are % of the\n" +
    "bucket's attempts, so completed + failures add up to about 100%)",
);
console.table(
  PREDICTION_BUCKETS.map((bucket) => {
    const c = calibration[bucket];
    const predicted = c.attempted === 0 ? null : c.predictedSum / c.attempted;
    const actual = c.attempted === 0 ? null : c.completed / c.attempted;

    return {
      "predicted bucket": bucket,
      attempts: c.attempted,
      "avg predicted": predicted === null ? "-" : `${Math.round(predicted * 100)}%`,
      actual: actual === null ? "-" : `${Math.round(actual * 100)}%`,
      gap:
        predicted === null || actual === null
          ? "-"
          : `${Math.round((actual - predicted) * 100)} pts`,
      "in lane": pct(c.failures.IN_LANE, c.attempted),
      "at receiver": pct(c.failures.WON_AT_RECEIVER, c.attempted),
      miscontrol: pct(c.failures.RECEIVER_MISCONTROL, c.attempted),
      recollected: pct(c.failures.RECOLLECTED, c.attempted),
      "out of play": pct(c.failures.OUT_OF_PLAY, c.attempted),
    };
  }),
);

{
  const total = KEEPER_SHOT_OUTCOMES.reduce(
    (sum, outcome) => sum + keeperTotals[outcome],
    0,
  );

  console.log(
    "\nKEEPERS: what happened to shots that ended as a save or a goal\n" +
      "(NO_ATTEMPT = never moved for it, NO_REACH = sent diving but too far,\n" +
      "DIVE_TOO_FAR = crossing point beyond dive range, DIVE_TOO_LATE = in range\n" +
      "but the shot beat him, ROLL_FAILED = in reach but the roll failed,\n" +
      "NO_CONTACT = roll succeeded but he never reached the ball,\n" +
      "UNPREDICTED = not seen as on target; gap = his distance from where the\n" +
      "ball crossed, in metres)",
  );
  console.table(
    KEEPER_SHOT_OUTCOMES.map((outcome) => ({
      outcome,
      count: keeperTotals[outcome],
      share: pct(keeperTotals[outcome], total),
      "avg gap (m)":
        outcome === "SAVED" || keeperTotals[outcome] === 0
          ? "-"
          : (keeperGapTotals[outcome] / keeperTotals[outcome]).toFixed(1),
      "keeper out at shot (m)":
        keeperTotals[outcome] === 0
          ? "-"
          : (keeperOutTotals[outcome] / keeperTotals[outcome]).toFixed(1),
      "shot distance (m)":
        keeperTotals[outcome] === 0
          ? "-"
          : (shotDistanceTotals[outcome] / keeperTotals[outcome]).toFixed(1),
    })),
  );
  console.log(
    `save rolls: ${keeperRolls}, average save chance on those rolls: ` +
      `${keeperRolls === 0 ? "-" : Math.round((keeperRollChanceSum / keeperRolls) * 100) + "%"}`,
  );

  console.log("\nOPEN-PLAY XGOT CALIBRATION");
  console.table(
    XGOT_BUCKETS.map((bucket) => {
      const stats = xgotCalibration[bucket];
      if (!stats) throw new Error(`Missing xGOT calibration bucket: ${bucket}`);
      return {
        xGOT: bucket,
        shots: stats.shots,
        "mean predicted": stats.shots
          ? (stats.xgotSum / stats.shots).toFixed(3)
          : "-",
        goals: stats.goals,
        "actual goal rate": pct(stats.goals, stats.shots),
      };
    }).filter((row) => row.shots > 0),
  );

  const keepers = [...keeperReports.values()];
  const totalGoalsPrevented = keepers.reduce(
    (sum, keeper) => sum + keeper.goalsPrevented,
    0,
  );
  const keeperAppearances = keepers.reduce(
    (sum, keeper) => sum + keeper.appearances,
    0,
  );
  console.log(
    `goals prevented: ${totalGoalsPrevented.toFixed(2)} total, ` +
      `${keeperAppearances === 0 ? "-" : (totalGoalsPrevented / keeperAppearances).toFixed(3)} per keeper appearance`,
  );
  console.table(
    keepers.map((keeper) => ({
      keeper: `${keeper.teamName} — ${keeper.playerName}`,
      matches: keeper.appearances,
      shotsFaced: keeper.shotsOnTargetFaced,
      xGOT: keeper.xgotFaced.toFixed(2),
      goals: keeper.goalsConceded,
      goalsPrevented: keeper.goalsPrevented.toFixed(2),
      savePct: pct(keeper.shotsOnTargetSaved, keeper.shotsOnTargetFaced),
      expectedSavePct:
        keeper.shotsOnTargetFaced === 0
          ? "-"
          : `${Math.round((1 - keeper.xgotFaced / keeper.shotsOnTargetFaced) * 100)}%`,
      bigChances: keeper.bigChancesFaced,
      bigSaves: keeper.bigSaves,
      keeperOutAvg:
        keeper.keeperOutAtShotCount === 0
          ? "-"
          : (
              keeper.keeperOutAtShotSum / keeper.keeperOutAtShotCount
            ).toFixed(2),
      penaltyShotsFaced: keeper.penaltyShotsOnTargetFaced,
      penaltyXGOT: keeper.penaltyXgotFaced.toFixed(2),
      penaltyGoals: keeper.penaltyGoalsConceded,
      penaltyGoalsPrevented: keeper.penaltyGoalsPrevented.toFixed(2),
    })),
  );
}

{
  const totalPossession =
    sides.home.possessionSeconds + sides.away.possessionSeconds;

  const attempts = (side: SideTotals): number =>
    PASS_KINDS.reduce((sum, kind) => sum + side.kinds[kind].attempted, 0);
  const completed = (side: SideTotals): number =>
    PASS_KINDS.reduce((sum, kind) => sum + side.kinds[kind].completed, 0);

  console.log(
    "\nTACTICS, HOME vs AWAY (totals over all matches)\n" +
      "(change tactics with HOME_STYLE / AWAY_STYLE / HOME_MENTALITY / AWAY_MENTALITY;\n" +
      "'int. suffered' = the OTHER side's interceptions per 100 of this side's passes)",
  );
  console.table(
    (["home", "away"] as const).map((key) => {
      const side = sides[key];
      const other = sides[key === "home" ? "away" : "home"];
      const total = attempts(side);
      const matches = Math.max(1, side.matches);

      return {
        side: key,
        team: side.label,
        "possession %": pct(side.possessionSeconds, totalPossession),
        "passes/match": Math.round(total / matches),
        "completed %": pct(completed(side), total),
        "short %": pct(side.kinds.SHORT.attempted, total),
        "through %": pct(side.kinds.THROUGH.attempted, total),
        "long %": pct(side.kinds.LONG.attempted, total),
        "cross %": pct(side.kinds.CROSS.attempted, total),
        "int. suffered /100": total
          ? ((other.interceptionsMade / total) * 100).toFixed(1)
          : "-",
        "shots/match": (side.shots / matches).toFixed(1),
        "goals/match": (side.goals / matches).toFixed(1),
      };
    }),
  );
}

{
  const totalShots = SHOT_DISTANCE_BANDS.reduce(
    (sum, band) => sum + shotBands[band].shots,
    0,
  );

  console.log(
    "\nSHOTS BY DISTANCE FROM GOAL (all shots, both teams)\n" +
      "(rough real-football reference: most shots come from 6-18 m; goals per shot about\n" +
      "35-40% inside 6 m, 10-15% at 6-12 m, 5-8% at 12-18 m, 2-4% beyond that)",
  );
  console.table(
    SHOT_DISTANCE_BANDS.map((band) => {
      const b = shotBands[band];

      return {
        distance: band,
        shots: b.shots,
        share: pct(b.shots, totalShots),
        "on target %": pct(b.onTarget, b.shots),
        goals: b.goals,
        "goals / shot": pct(b.goals, b.shots),
      };
    }),
  );
}

console.log(
  "\nSHOT BLOCKS BY DEFENDER ROLE: per player per match\n" +
    "(blocked % = blocks as a share of all shots taken; real football is\n" +
    "roughly 25-30%, so 15-30% is a reasonable target here)",
);
console.table(
  [
    ...[...byRole.entries()].map(([role, t]) => [role, t] as const),
    ["ALL", overall] as const,
  ].map(([role, t]) => ({
    role,
    "blocks/player": (t.blocks / Math.max(1, t.players)).toFixed(2),
    blocks: t.blocks,
    "blocked % of shots": role === "ALL" ? pct(t.blocks, overall.shots) : "-",
  })),
);



console.log(
  "\nCARRIES BY ROLE: how far a player takes the ball between getting it and giving it up\n" +
    "(straight-line metres, once per possession; includes the wait before releasing a pass)",
);
console.table(
  [
    ...[...byRole.entries()].map(([role, t]) => [role, t] as const),
    ["ALL", overall] as const,
  ].map(([role, t]) => ({
    role,
    "carries/player/match": (t.carries / Math.max(1, t.players)).toFixed(0),
    "avg carry (m)": t.carries === 0 ? "-" : (t.carryDistance / t.carries).toFixed(1),
    "% 15 m or more": pct(t.longCarries, t.carries),
    "% 25 m or more": pct(t.veryLongCarries, t.carries),
    "longest (m)": t.longestCarry.toFixed(0),
    "carried/player/match (m)": (t.carryDistance / Math.max(1, t.players)).toFixed(0),
  })),
);