import type { MatchState } from "../types/match.types.js";
import type { PenaltyOutcome } from "../types/match.types.js";
import {
  getPredictionBucket,
  getShotDistanceBand,
  getXgBucket,
  getXgotBucket,
} from "../types/statistics.types.js";
import type {
  DuelKind,
  DuelResultKind,
  KeeperShotOutcome,
  PassBreakdown,
  PassFailureReason,
  PassKind,
  PassTypeStats,
} from "../types/statistics.types.js";

export interface DuelRecord {
  tacklerTeamId: string;
  tacklerId: string;
  carrierTeamId: string;
  carrierId: string;
  kind: DuelKind;
  result: DuelResultKind;
}

export class MatchStatisticsService {
  static recordPossession(
    match: MatchState,
    deltaTime: number,
  ): void {
    const teamId = match.ball.possessionTeamId;

    if (!teamId) return;

    if (teamId === match.homeTeam.id) {
      match.statistics.home.possessionSeconds += deltaTime;
    } else if (teamId === match.awayTeam.id) {
      match.statistics.away.possessionSeconds += deltaTime;
    }
  }

  static recordPass(
    match: MatchState,
    teamId: string,
    playerId: string,
    kind: PassKind = "SHORT",
  ): void {
    const team = this.getTeamStatistics(match, teamId);
    const player = match.statistics.players[playerId];

    team.passesAttempted++;
    this.addPass(team, kind, "attempted");

    if (player) {
      player.passesAttempted++;
      this.addPass(player, kind, "attempted");
    }
  }

  static completePass(
    match: MatchState,
    teamId: string,
    playerId: string,
    kind: PassKind = "SHORT",
  ): void {
    const team = this.getTeamStatistics(match, teamId);
    const player = match.statistics.players[playerId];

    team.passesCompleted++;
    this.addPass(team, kind, "completed");

    if (player) {
      player.passesCompleted++;
      this.addPass(player, kind, "completed");
    }
  }

  // Team-level record of why a pass did not reach a teammate.
  static recordPassFailure(
    match: MatchState,
    teamId: string,
    kind: PassKind,
    reason: PassFailureReason,
  ): void {
    this.getTeamStatistics(match, teamId).passFailures[kind][reason]++;
  }

  static recordOffside(
    match: MatchState,
    attackingTeamId: string,
    playerId: string,
    defensiveLinePlayerIds: string[],
    lastDefenderId: string,
  ): void {
    this.getTeamStatistics(match, attackingTeamId).offsides++;

    const attacker = match.statistics.players[playerId];
    if (!attacker) {
      throw new Error(`Missing match statistics for offside player: ${playerId}`);
    }
    attacker.offsides++;

    for (const defenderId of new Set(defensiveLinePlayerIds)) {
      const defender = match.statistics.players[defenderId];
      if (!defender) {
        throw new Error(`Missing match statistics for defender: ${defenderId}`);
      }
      defender.offsidesForced++;
    }

    const lastDefender = match.statistics.players[lastDefenderId];
    if (!lastDefender) {
      throw new Error(`Missing match statistics for last defender: ${lastDefenderId}`);
    }
    lastDefender.offsidesAsLastDefender++;
  }

  // Compares the evaluator's predicted completion with the real outcome.
  static recordPassPrediction(
    match: MatchState,
    teamId: string,
    predicted: number,
    completed: boolean,
    reason?: PassFailureReason,
  ): void {
    const bucket =
      this.getTeamStatistics(match, teamId).passCalibration[
        getPredictionBucket(predicted)
      ];

    bucket.attempted++;
    bucket.predictedSum += predicted;
    if (completed) bucket.completed++;
    else if (reason) bucket.failures[reason]++;
  }

  // What the defending keeper did with a shot that ended as a save or goal.
  static recordKeeperShot(
    match: MatchState,
    defendingTeamId: string,
    outcome: KeeperShotOutcome,
    rollChance?: number,
    gapAtGoal?: number,
    keeperOut?: number,
    shotDistance?: number,
  ): void {
    const team = this.getTeamStatistics(match, defendingTeamId);

    team.keeperShots[outcome]++;

    if (gapAtGoal !== undefined) {
      team.keeperGapSum[outcome] += gapAtGoal;
    }

    if (keeperOut !== undefined) {
      team.keeperOutSum[outcome] += keeperOut;
    }

    if (shotDistance !== undefined) {
      team.shotDistanceSum[outcome] += shotDistance;
    }

    if (rollChance !== undefined) {
      team.saveRolls++;
      team.saveRollChanceSum += rollChance;
    }
  }

  // Shots and goals by how far the shooter was from goal.
  static recordShotByDistance(
    match: MatchState,
    teamId: string,
    distance: number,
    onTarget: boolean,
  ): void {
    const band =
      this.getTeamStatistics(match, teamId).shotsByDistance[
        getShotDistanceBand(distance)
      ];

    band.shots++;
    if (onTarget) band.onTarget++;
  }

  static recordGoalByDistance(
    match: MatchState,
    teamId: string,
    distance: number,
  ): void {
    this.getTeamStatistics(match, teamId).shotsByDistance[
      getShotDistanceBand(distance)
    ].goals++;
  }

  static recordShot(
    match: MatchState,
    teamId: string,
    playerId: string,
    onTarget: boolean,
    xg: number,
    isPenalty: boolean,
  ): void {
    const team = this.getTeamStatistics(match, teamId);
    const player = match.statistics.players[playerId];

    team.shots++;
    team.xg += xg;
    if (isPenalty) {
      team.penaltyXg += xg;
    } else {
      const xgBucket = team.shotsByXg[getXgBucket(xg)];
      if (!xgBucket) throw new Error(`Missing xG bucket for value: ${xg}`);
      xgBucket.shots++;
      xgBucket.xgSum += xg;
    }

    if (onTarget) {
      team.shotsOnTarget++;
    }

    if (player) {
      player.shots++;
      player.xg += xg;

      if (onTarget) {
        player.shotsOnTarget++;
      }
    }
  }

  static recordGoal(
    match: MatchState,
    teamId: string,
    scorerId?: string,
    xg?: number,
    isPenalty = false,
  ): void {
    const team = this.getTeamStatistics(match, teamId);

    team.goals++;
    if (xg !== undefined && !isPenalty) {
      const xgBucket = team.shotsByXg[getXgBucket(xg)];
      if (!xgBucket) throw new Error(`Missing xG bucket for value: ${xg}`);
      xgBucket.goals++;
    }

    if (scorerId) {
      const player = match.statistics.players[scorerId];

      if (player) {
        player.goals++;
      }
    }
  }

  static recordChanceCreated(
    match: MatchState,
    teamId: string,
    playerId: string,
  ): void {
    const team = this.getTeamStatistics(match, teamId);
    const player = match.statistics.players[playerId];

    team.chancesCreated++;

    if (player) {
      player.chancesCreated++;
    }
  }

  static recordTackle(
    match: MatchState,
    teamId: string,
    playerId: string,
    successful: boolean,
  ): void {
    const team = this.getTeamStatistics(match, teamId);
    const player = match.statistics.players[playerId];

    team.tacklesAttempted++;

    if (successful) {
      team.tacklesWon++;
    }

    if (player) {
      player.tacklesAttempted++;

      if (successful) {
        player.tacklesWon++;
      }
    }
  }

  /**
   * Records the detail of a tackle duel from both sides. Call it right
   * after recordTackle (which keeps counting attempts and clean wins).
   */
  static recordDuel(match: MatchState, duel: DuelRecord): void {
    const tacklerTeam = this.getTeamStatistics(match, duel.tacklerTeamId);
    const tacklerPlayer = match.statistics.players[duel.tacklerId];
    const carrierTeam = this.getTeamStatistics(match, duel.carrierTeamId);
    const carrierPlayer = match.statistics.players[duel.carrierId];

    // Tackler's side.
    if (duel.result === "LOOSE") {
      tacklerTeam.tacklesLoose++;
      if (tacklerPlayer) tacklerPlayer.tacklesLoose++;
    } else if (duel.result === "BEATEN") {
      tacklerTeam.tacklesBeaten++;
      if (tacklerPlayer) tacklerPlayer.tacklesBeaten++;
    }

    // Carrier's side.
    for (const holder of [carrierTeam, carrierPlayer]) {
      if (!holder) continue;

      const stats = holder.duelBreakdown[duel.kind];
      stats.faced++;

      if (duel.result === "BEATEN") stats.kept++;
      else if (duel.result === "WON") stats.dispossessed++;
      else stats.loose++;
    }
  }

  static recordInterception(
    match: MatchState,
    teamId: string,
    playerId: string,
  ): void {
    const team = this.getTeamStatistics(match, teamId);
    const player = match.statistics.players[playerId];

    team.interceptions++;

    if (player) {
      player.interceptions++;
    }
  }

  // A defender got in the way of a shot and stopped it reaching the goalkeeper.
    static recordBlock(match: MatchState, playerId: string): void {
      const player = match.statistics.players[playerId];

      if (player) {
        player.blocks++;
      }
    }

  static recordAssist(
    match: MatchState,
    assisterId: string,
  ): void {
    const player = match.statistics.players[assisterId];

    if (player) {
      player.assists++;
    }
  }

  static recordSave(
    match: MatchState,
    teamId: string,
    goalkeeperId: string,
  ): void {
    const team = this.getTeamStatistics(match, teamId);
    const player = match.statistics.players[goalkeeperId];

    team.saves++;

    if (player) {
      player.saves++;
    }
  }

  static recordKeeperXgot(
    match: MatchState,
    defendingTeamId: string,
    goalkeeperId: string,
    xgot: number,
    outcome: "SAVED" | "GOAL",
    isPenalty: boolean,
    keeperOutAtShot?: number,
  ): void {
    const team = this.getTeamStatistics(match, defendingTeamId);
    const goalkeeper = match.statistics.players[goalkeeperId];
    if (!goalkeeper) {
      throw new Error(`Missing match statistics for goalkeeper: ${goalkeeperId}`);
    }

    goalkeeper.shotsOnTargetFaced++;
    if (outcome === "SAVED") goalkeeper.shotsOnTargetSaved++;
    if (isPenalty) goalkeeper.penaltyShotsOnTargetFaced++;

    goalkeeper.xgotFaced += xgot;
    if (xgot > 0.5) goalkeeper.bigChancesFaced++;
    if (outcome === "SAVED" && xgot > 0.5) goalkeeper.bigSaves++;

    if (isPenalty) {
      goalkeeper.penaltyXgotFaced += xgot;
    } else {
      const bucket = team.shotsByXgot[getXgotBucket(xgot)];
      if (!bucket) {
        throw new Error(`Missing xGOT bucket for value: ${xgot}`);
      }
      bucket.shots++;
      bucket.xgotSum += xgot;
      if (outcome === "GOAL") bucket.goals++;
    }

    const prevented = xgot - (outcome === "GOAL" ? 1 : 0);
    goalkeeper.goalsPrevented += prevented;

    if (outcome === "GOAL") {
      goalkeeper.goalsConceded++;
      if (isPenalty) goalkeeper.penaltyGoalsConceded++;
    }

    if (isPenalty) goalkeeper.penaltyGoalsPrevented += prevented;

    if (keeperOutAtShot !== undefined) {
      goalkeeper.keeperOutAtShotSum += keeperOutAtShot;
      goalkeeper.keeperOutAtShotCount++;
    }
  }

  static recordFoul(
    match: MatchState,
    offendingTeamId: string,
    foulerId: string,
    fouledTeamId: string,
    fouledPlayerId: string,
  ): void {
    const offendingTeam = this.getTeamStatistics(match, offendingTeamId);
    const fouledTeam = this.getTeamStatistics(match, fouledTeamId);
    const fouler = match.statistics.players[foulerId];
    const fouled = match.statistics.players[fouledPlayerId];
    if (!fouler || !fouled) {
      throw new Error("Cannot record a foul for a player without match statistics");
    }

    offendingTeam.foulsCommitted++;
    fouledTeam.foulsSuffered++;
    fouler.foulsCommitted++;
    fouled.foulsSuffered++;
  }

  static recordCard(
    match: MatchState,
    teamId: string,
    playerId: string,
    card: "YELLOW" | "RED",
  ): void {
    const team = this.getTeamStatistics(match, teamId);
    const player = match.statistics.players[playerId];
    if (!player) {
      throw new Error("Cannot record a card for a player without match statistics");
    }

    if (card === "YELLOW") {
      team.yellowCards++;
      player.yellowCards++;
    } else {
      team.redCards++;
      player.redCards++;
    }
  }

  static recordPenaltyAward(
    match: MatchState,
    awardedTeamId: string,
    awardedPlayerId: string,
    offendingTeamId: string,
    foulerId: string,
  ): void {
    const awardedTeam = this.getTeamStatistics(match, awardedTeamId);
    const offendingTeam = this.getTeamStatistics(match, offendingTeamId);
    const awardedPlayer = match.statistics.players[awardedPlayerId];
    const fouler = match.statistics.players[foulerId];
    if (!awardedPlayer || !fouler) {
      throw new Error("Cannot record a penalty for a player without match statistics");
    }

    awardedTeam.penaltiesAwarded++;
    offendingTeam.penaltiesConceded++;
    awardedPlayer.penaltiesAwarded++;
    fouler.penaltiesConceded++;
  }

  static recordPenaltyAttempt(
    match: MatchState,
    teamId: string,
    takerId: string,
  ): void {
    const team = this.getTeamStatistics(match, teamId);
    const taker = match.statistics.players[takerId];
    if (!taker) {
      throw new Error("Cannot record a penalty attempt for a player without match statistics");
    }

    team.penaltyAttempts++;
    taker.penaltyAttempts++;
  }

  static recordPenaltyOutcome(
    match: MatchState,
    teamId: string,
    takerId: string,
    outcome: Exclude<PenaltyOutcome, "AWARDED">,
  ): void {
    const team = this.getTeamStatistics(match, teamId);
    const taker = match.statistics.players[takerId];
    if (!taker) {
      throw new Error("Cannot record a penalty outcome for a player without match statistics");
    }

    switch (outcome) {
      case "SCORED":
        team.penaltiesScored++;
        taker.penaltiesScored++;
        break;
      case "SAVED":
        team.penaltiesSaved++;
        taker.penaltiesSaved++;
        break;
      case "MISSED":
        team.penaltiesMissed++;
        taker.penaltiesMissed++;
        break;
      case "BLOCKED":
        team.penaltiesBlocked++;
        taker.penaltiesBlocked++;
        break;
      case "FAILED":
        team.penaltiesFailed++;
        taker.penaltiesFailed++;
        break;
    }
  }

  static getPossessionPercentage(match: MatchState) {
    const home = match.statistics.home.possessionSeconds;
    const away = match.statistics.away.possessionSeconds;

    const total = home + away;

    if (total === 0) {
      return { home: 0, away: 0 };
    }

    const homePercentage = (home / total) * 100;

    return {
      home: Number(homePercentage.toFixed(1)),
      away: Number((100 - homePercentage).toFixed(1)),
    };
  }

  static recordCarry(
    match: MatchState,
    playerId: string,
    distance: number,
  ): void {
    const player = match.statistics.players[playerId];

    if (!player) return;

    player.carries++;
    player.carryDistance += distance;
    if (distance >= 15) player.longCarries++;
    if (distance >= 25) player.veryLongCarries++;
    if (distance > player.longestCarry) player.longestCarry = distance;
  }

  static recordHeavyTouch(match: MatchState, playerId: string): void {
    const player = match.statistics.players[playerId];
    if (player) player.heavyTouches++;
  }

  static recordPressuredHeavyTouchAttempt(
    match: MatchState,
    playerId: string,
  ): void {
    const player = match.statistics.players[playerId];
    if (player) player.pressuredHeavyTouchAttempts++;
  }

  static recordPressuredHeavyTouchWin(
    match: MatchState,
    playerId: string,
  ): void {
    const player = match.statistics.players[playerId];
    if (player) player.pressuredHeavyTouchWins++;
  }

  static recordDribbleAttempt(match: MatchState, playerId: string): void {
    const player = match.statistics.players[playerId];
    if (player) player.dribblesAttempted++;
  }

  static recordDribbleWin(match: MatchState, playerId: string): void {
    const player = match.statistics.players[playerId];
    if (player) player.dribblesWon++;
  }

  static recordProximityTakeOnResult(
    match: MatchState,
    playerId: string,
    won: boolean,
  ): void {
    const player = match.statistics.players[playerId];
    if (!player) return;

    if (won) player.proximityTakeOnsWon++;
    else player.proximityTakeOnsLost++;
  }

  static recordClearance(
    match: MatchState,
    playerId: string,
    inOwnBox: boolean,
  ): void {
    const player = match.statistics.players[playerId];
    if (!player) return;

    player.clearances++;
    if (inOwnBox) player.clearancesInOwnBox++;
  }

  static recordClearanceWon(match: MatchState, playerId: string): void {
    const player = match.statistics.players[playerId];
    if (player) player.clearancesWon++;
  }

  static recordClearanceFailed(match: MatchState, playerId: string): void {
    const player = match.statistics.players[playerId];
    if (player) player.clearancesFailed++;
  }

  static recordClearanceShotConceded(
    match: MatchState,
    playerId: string,
  ): void {
    const player = match.statistics.players[playerId];
    if (player) player.clearanceShotsConceded++;
  }

  static getPassingAccuracy(match: MatchState) {
    const calculate = (
      attempted: number,
      completed: number,
    ) => attempted === 0
      ? 0
      : Number(((completed / attempted) * 100).toFixed(1));

    return {
      home: calculate(
        match.statistics.home.passesAttempted,
        match.statistics.home.passesCompleted,
      ),

      away: calculate(
        match.statistics.away.passesAttempted,
        match.statistics.away.passesCompleted,
      ),
    };
  }

  // Attempts and completions for one pass type, for a team or a player.
  static getPassTypeStats(
    stats: { passBreakdown: PassBreakdown },
    kind: PassKind,
  ): PassTypeStats {
    return stats.passBreakdown[kind];
  }

  private static addPass(
    holder: { passBreakdown: PassBreakdown },
    kind: PassKind,
    field: "attempted" | "completed",
  ): void {
    holder.passBreakdown[kind][field]++;
  }

  private static getTeamStatistics(
    match: MatchState,
    teamId: string,
  ) {
    if (teamId === match.homeTeam.id) {
      return match.statistics.home;
    }

    if (teamId === match.awayTeam.id) {
      return match.statistics.away;
    }

    throw new Error(`Unknown team: ${teamId}`);
  }
}