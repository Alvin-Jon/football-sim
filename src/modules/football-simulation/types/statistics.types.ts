// How a pass was played. Keeper distribution counts as SHORT or LONG.
export type PassKind = "SHORT" | "THROUGH" | "LONG" | "CROSS";

export const PASS_KINDS: readonly PassKind[] = [
  "SHORT",
  "THROUGH",
  "LONG",
  "CROSS",
];

export interface PassTypeStats {
  attempted: number;
  completed: number;
}
export type PassBreakdown = Record<PassKind, PassTypeStats>;

export function createPassBreakdown(): PassBreakdown {
  return {
    SHORT: { attempted: 0, completed: 0 },
    THROUGH: { attempted: 0, completed: 0 },
    LONG: { attempted: 0, completed: 0 },
    CROSS: { attempted: 0, completed: 0 },
  };
}

// --- Tackle duels ------------------------------------------------------
// TAKE_ON: the carrier was dribbling / moving when tackled.
// SHIELD:  the carrier was stationary and protecting the ball.
export type DuelKind = "TAKE_ON" | "SHIELD";

// WON    - tackler took the ball cleanly.
// LOOSE  - ball knocked free.
// BEATEN - carrier got past the tackler and kept the ball.
export type DuelResultKind = "WON" | "LOOSE" | "BEATEN";

export const DUEL_KINDS: readonly DuelKind[] = ["TAKE_ON", "SHIELD"];

// Seen from the CARRIER's side.
export interface CarrierDuelStats {
  faced: number; // tackles attempted against him
  kept: number; // he beat the tackler and kept the ball
  dispossessed: number; // tackler won it cleanly
  loose: number; // ball knocked free
}
export type DuelBreakdown = Record<DuelKind, CarrierDuelStats>;

export function createDuelBreakdown(): DuelBreakdown {
  return {
    TAKE_ON: { faced: 0, kept: 0, dispossessed: 0, loose: 0 },
    SHIELD: { faced: 0, kept: 0, dispossessed: 0, loose: 0 },
  };
}

// --- Pass failures -----------------------------------------------------
// Why a pass ended without a teammate controlling it.
export type PassFailureReason =
  | "IN_LANE" // an opponent won it away from the target
  | "WON_AT_RECEIVER" // an opponent won it within ~3m of the intended receiver
  | "RECEIVER_MISCONTROL" // the intended receiver miscontrolled, opponent got it
  | "UNTARGETED" // no intended receiver (keeper punt etc.)
  | "RECOLLECTED" // the passer got his own pass back; it never reached anyone
  | "OFFSIDE"
  | "OUT_OF_PLAY";

export const PASS_FAILURE_REASONS: readonly PassFailureReason[] = [
  "IN_LANE",
  "WON_AT_RECEIVER",
  "RECEIVER_MISCONTROL",
  "UNTARGETED",
  "RECOLLECTED",
  "OFFSIDE",
  "OUT_OF_PLAY",
];

export type PassFailureBreakdown = Record<
  PassKind,
  Record<PassFailureReason, number>
>;

export function createPassFailureBreakdown(): PassFailureBreakdown {
  const row = (): Record<PassFailureReason, number> => ({
    IN_LANE: 0,
    WON_AT_RECEIVER: 0,
    RECEIVER_MISCONTROL: 0,
    UNTARGETED: 0,
    RECOLLECTED: 0,
    OFFSIDE: 0,
    OUT_OF_PLAY: 0,
  });

  return { SHORT: row(), THROUGH: row(), LONG: row(), CROSS: row() };
}

// --- Pass prediction calibration ---------------------------------------
// The evaluator's predicted completion probability vs what happened.
export const PREDICTION_BUCKETS = [
  "<50%",
  "50-60%",
  "60-70%",
  "70-80%",
  "80-90%",
  "90%+",
] as const;

export type PredictionBucket = (typeof PREDICTION_BUCKETS)[number];

export interface CalibrationStats {
  attempted: number;
  completed: number;
  predictedSum: number;
  failures: Record<PassFailureReason, number>;
}

export type PassCalibration = Record<PredictionBucket, CalibrationStats>;

export function createPassCalibration(): PassCalibration {
  const row = (): CalibrationStats => ({
    attempted: 0,
    completed: 0,
    predictedSum: 0,
    failures: {
      IN_LANE: 0,
      WON_AT_RECEIVER: 0,
      RECEIVER_MISCONTROL: 0,
      UNTARGETED: 0,
      RECOLLECTED: 0,
      OFFSIDE: 0,
      OUT_OF_PLAY: 0,
    },
  });

  return {
    "<50%": row(),
    "50-60%": row(),
    "60-70%": row(),
    "70-80%": row(),
    "80-90%": row(),
    "90%+": row(),
  };
}

export function getPredictionBucket(probability: number): PredictionBucket {
  if (probability < 0.5) return "<50%";
  if (probability < 0.6) return "50-60%";
  if (probability < 0.7) return "60-70%";
  if (probability < 0.8) return "70-80%";
  if (probability < 0.9) return "80-90%";
  return "90%+";
}

// --- What the goalkeeper did with shots he faced ----------------------
// Counted for the DEFENDING team. Only shots that ended as a save or a goal.
export type KeeperShotOutcome =
  | "SAVED"
  | "GOAL_NO_ATTEMPT" // he never even tried to move for it
  | "GOAL_DIVE_TOO_FAR" // the crossing point was beyond his dive range from the start
  | "GOAL_DIVE_TOO_LATE" // in range, but the shot arrived before he did
  | "GOAL_ROLL_FAILED" // within reach; the save roll failed
  | "GOAL_NO_CONTACT" // roll succeeded but he never got to the ball
  | "GOAL_UNPREDICTED"; // the shot was not predicted on target (deflection etc.)

export const KEEPER_SHOT_OUTCOMES: readonly KeeperShotOutcome[] = [
  "SAVED",
  "GOAL_NO_ATTEMPT",
  "GOAL_DIVE_TOO_FAR",
  "GOAL_DIVE_TOO_LATE",
  "GOAL_ROLL_FAILED",
  "GOAL_NO_CONTACT",
  "GOAL_UNPREDICTED",
];

export type KeeperShotBreakdown = Record<KeeperShotOutcome, number>;

export function createKeeperShotBreakdown(): KeeperShotBreakdown {
  return {
    SAVED: 0,
    GOAL_NO_ATTEMPT: 0,
    GOAL_DIVE_TOO_FAR: 0,
    GOAL_DIVE_TOO_LATE: 0,
    GOAL_ROLL_FAILED: 0,
    GOAL_NO_CONTACT: 0,
    GOAL_UNPREDICTED: 0,
  };
}

// --- Shots by distance from goal ---------------------------------------
export const SHOT_DISTANCE_BANDS = [
  "0-6 m",
  "6-12 m",
  "12-18 m",
  "18-25 m",
  "25+ m",
] as const;

export type ShotDistanceBand = (typeof SHOT_DISTANCE_BANDS)[number];

export interface ShotBandStats {
  shots: number;
  onTarget: number;
  goals: number;
}

export type ShotDistanceBreakdown = Record<ShotDistanceBand, ShotBandStats>;

export function createShotDistanceBreakdown(): ShotDistanceBreakdown {
  const row = (): ShotBandStats => ({ shots: 0, onTarget: 0, goals: 0 });

  return {
    "0-6 m": row(),
    "6-12 m": row(),
    "12-18 m": row(),
    "18-25 m": row(),
    "25+ m": row(),
  };
}

export function getShotDistanceBand(distance: number): ShotDistanceBand {
  if (distance < 6) return "0-6 m";
  if (distance < 12) return "6-12 m";
  if (distance < 18) return "12-18 m";
  if (distance < 25) return "18-25 m";
  return "25+ m";
}

export const XG_BUCKETS = Array.from({ length: 20 }, (_, index) => {
  const lower = index / 20;
  const upper = (index + 1) / 20;
  return `${lower.toFixed(2)}-${upper.toFixed(2)}`;
});

export interface XgBucketStats {
  shots: number;
  goals: number;
  xgSum: number;
}

export type XgBucketBreakdown = Record<string, XgBucketStats>;

export function createXgBucketBreakdown(): XgBucketBreakdown {
  return Object.fromEntries(
    XG_BUCKETS.map((bucket) => [
      bucket,
      { shots: 0, goals: 0, xgSum: 0 },
    ]),
  );
}

export function getXgBucket(xg: number): string {
  const index = Math.min(19, Math.floor(Math.max(0, Math.min(1, xg)) * 20));
  const lower = index / 20;
  const upper = (index + 1) / 20;
  return `${lower.toFixed(2)}-${upper.toFixed(2)}`;
}

export const XGOT_BUCKETS = Array.from({ length: 10 }, (_, index) => {
  const lower = index / 10;
  const upper = (index + 1) / 10;
  return `${lower.toFixed(1)}-${upper.toFixed(1)}`;
});

export interface XgotBucketStats {
  shots: number;
  goals: number;
  xgotSum: number;
}

export type XgotBucketBreakdown = Record<string, XgotBucketStats>;

export function createXgotBucketBreakdown(): XgotBucketBreakdown {
  return Object.fromEntries(
    XGOT_BUCKETS.map((bucket) => [
      bucket,
      { shots: 0, goals: 0, xgotSum: 0 },
    ]),
  );
}

export function getXgotBucket(xgot: number): string {
  const index = Math.min(
    9,
    Math.floor(Math.max(0, Math.min(1, xgot)) * 10),
  );
  const lower = index / 10;
  const upper = (index + 1) / 10;
  return `${lower.toFixed(1)}-${upper.toFixed(1)}`;
}

export interface TeamMatchStatistics {
  possessionSeconds: number;

  passesAttempted: number;
  passesCompleted: number;
  passBreakdown: PassBreakdown;
  passFailures: PassFailureBreakdown;
  passCalibration: PassCalibration;

  keeperShots: KeeperShotBreakdown;
  shotsByXgot: XgotBucketBreakdown;
  // Sum of the keeper's distance (m) from the crossing point when each goal
  // went in, per outcome.
  shotsByDistance: ShotDistanceBreakdown;
  keeperGapSum: KeeperShotBreakdown;
  // Sums per outcome, measured when the shot was taken: how far the keeper
  // was from his goal line, and how far the shooter was from goal.
  keeperOutSum: KeeperShotBreakdown;
  shotDistanceSum: KeeperShotBreakdown;
  saveRolls: number;
  saveRollChanceSum: number;

  shots: number;
  shotsOnTarget: number;
  xg: number;
  penaltyXg: number;
  shotsByXg: XgBucketBreakdown;
  chancesCreated: number;

  goals: number;

  tacklesAttempted: number;
  tacklesWon: number;
  tacklesLoose: number;
  tacklesBeaten: number;
  duelBreakdown: DuelBreakdown;

  interceptions: number;
  saves: number;
  foulsCommitted: number;
  foulsSuffered: number;
  yellowCards: number;
  redCards: number;
  offsides: number;
  penaltiesAwarded: number;
  penaltiesConceded: number;
  penaltyAttempts: number;
  penaltiesScored: number;
  penaltiesSaved: number;
  penaltiesMissed: number;
  penaltiesBlocked: number;
  penaltiesFailed: number;
}

export interface PlayerMatchStatistics {
  minutesPlayed: number;
  passesAttempted: number;
  passesCompleted: number;
  passBreakdown: PassBreakdown;

  shots: number;
  shotsOnTarget: number;
  xg: number;
  chancesCreated: number;
  goals: number;
  assists: number;

  carries: number;
  carryDistance: number;
  longCarries: number;
  veryLongCarries: number;
  longestCarry: number;
  dribblesAttempted: number;
  dribblesWon: number;
  heavyTouches: number;
  pressuredHeavyTouchAttempts: number;
  pressuredHeavyTouchWins: number;
  proximityTakeOnsWon: number;
  proximityTakeOnsLost: number;
  clearances: number;
  headedClearances: number;
  clearancesWon: number;
  clearancesFailed: number;
  clearanceShotsConceded: number;
  clearancesInOwnBox: number;

  tacklesAttempted: number;
  tacklesWon: number;
  tacklesLoose: number;
  tacklesBeaten: number;
  duelBreakdown: DuelBreakdown;
  blocks: number;

  interceptions: number;
  saves: number;
  shotsOnTargetFaced: number;
  shotsOnTargetSaved: number;
  xgotFaced: number;
  goalsConceded: number;
  goalsPrevented: number;
  bigChancesFaced: number;
  bigSaves: number;
  keeperOutAtShotSum: number;
  keeperOutAtShotCount: number;
  penaltyShotsOnTargetFaced: number;
  penaltyXgotFaced: number;
  penaltyGoalsConceded: number;
  penaltyGoalsPrevented: number;
  foulsCommitted: number;
  foulsSuffered: number;
  yellowCards: number;
  redCards: number;
  offsides: number;
  offsidesForced: number;
  offsidesAsLastDefender: number;
  penaltiesAwarded: number;
  penaltiesConceded: number;
  penaltyAttempts: number;
  penaltiesScored: number;
  penaltiesSaved: number;
  penaltiesMissed: number;
  penaltiesBlocked: number;
  penaltiesFailed: number;
}

export interface MatchStatistics {
  home: TeamMatchStatistics;
  away: TeamMatchStatistics;

  players: Record<string, PlayerMatchStatistics>;
}

export function createTeamStatistics(): TeamMatchStatistics {
  return {
    possessionSeconds: 0,

    passesAttempted: 0,
    passesCompleted: 0,
    passBreakdown: createPassBreakdown(),
    passFailures: createPassFailureBreakdown(),
    passCalibration: createPassCalibration(),

    keeperShots: createKeeperShotBreakdown(),
    shotsByXgot: createXgotBucketBreakdown(),
    shotsByDistance: createShotDistanceBreakdown(),
    keeperGapSum: createKeeperShotBreakdown(),
    keeperOutSum: createKeeperShotBreakdown(),
    shotDistanceSum: createKeeperShotBreakdown(),
    saveRolls: 0,
    saveRollChanceSum: 0,

    shots: 0,
    shotsOnTarget: 0,
    xg: 0,
    penaltyXg: 0,
    shotsByXg: createXgBucketBreakdown(),
    chancesCreated: 0,

    

    goals: 0,

    tacklesAttempted: 0,
    tacklesWon: 0,
    tacklesLoose: 0,
    tacklesBeaten: 0,
    duelBreakdown: createDuelBreakdown(),

    interceptions: 0,
    saves: 0,
    foulsCommitted: 0,
    foulsSuffered: 0,
    yellowCards: 0,
    redCards: 0,
    offsides: 0,
    penaltiesAwarded: 0,
    penaltiesConceded: 0,
    penaltyAttempts: 0,
    penaltiesScored: 0,
    penaltiesSaved: 0,
    penaltiesMissed: 0,
    penaltiesBlocked: 0,
    penaltiesFailed: 0,
  };
}

export function createPlayerStatistics(): PlayerMatchStatistics {
  return {
    minutesPlayed: 0,
    passesAttempted: 0,
    passesCompleted: 0,
    passBreakdown: createPassBreakdown(),

    shots: 0,
    shotsOnTarget: 0,
    xg: 0,
    chancesCreated: 0,
    goals: 0,
    assists: 0,

    carries: 0,
    carryDistance: 0,
    longCarries: 0,
    veryLongCarries: 0,
    longestCarry: 0,
    dribblesAttempted: 0,
    dribblesWon: 0,
    heavyTouches: 0,
    pressuredHeavyTouchAttempts: 0,
    pressuredHeavyTouchWins: 0,
    proximityTakeOnsWon: 0,
    proximityTakeOnsLost: 0,
    clearances: 0,
    headedClearances: 0,
    clearancesWon: 0,
    clearancesFailed: 0,
    clearanceShotsConceded: 0,
    clearancesInOwnBox: 0,

    tacklesAttempted: 0,
    tacklesWon: 0,
    tacklesLoose: 0,
    tacklesBeaten: 0,
    duelBreakdown: createDuelBreakdown(),
    blocks: 0,

    interceptions: 0,
    saves: 0,
    shotsOnTargetFaced: 0,
    shotsOnTargetSaved: 0,
    xgotFaced: 0,
    goalsConceded: 0,
    goalsPrevented: 0,
    bigChancesFaced: 0,
    bigSaves: 0,
    keeperOutAtShotSum: 0,
    keeperOutAtShotCount: 0,
    penaltyShotsOnTargetFaced: 0,
    penaltyXgotFaced: 0,
    penaltyGoalsConceded: 0,
    penaltyGoalsPrevented: 0,
    foulsCommitted: 0,
    foulsSuffered: 0,
    yellowCards: 0,
    redCards: 0,
    offsides: 0,
    offsidesForced: 0,
    offsidesAsLastDefender: 0,
    penaltiesAwarded: 0,
    penaltiesConceded: 0,
    penaltyAttempts: 0,
    penaltiesScored: 0,
    penaltiesSaved: 0,
    penaltiesMissed: 0,
    penaltiesBlocked: 0,
    penaltiesFailed: 0,
  };
}