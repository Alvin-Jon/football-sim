import type { MatchState } from "../types/match.types.js";
import type { Player } from "../types/player.types.js";
import type {
  PassKind,
  PlayerMatchStatistics,
} from "../types/statistics.types.js";
import { PASS_KINDS } from "../types/statistics.types.js";
import type {
  PlayerMatchRating,
  PlayerRatingComponents,
  RatingRole,
} from "../types/player-rating.types.js";
import type { PlayerRole } from "./position-influence.service.js";
import { PositionInfluenceService } from "./position-influence.service.js";

export type {
  PlayerMatchRating,
  PlayerRatingComponents,
  RatingRole,
} from "../types/player-rating.types.js";

type TeamStatistics = MatchState["statistics"]["home"];

interface RoleWeights {
  chanceCreation: number;
  duels: number;
}

interface TeamWeights {
  scored: number;
  conceded: number;
  cleanSheet: number;
}

interface MatchContext {
  interceptionAverage: Map<PlayerRole, { average: number; players: number }>;
  outfieldInterceptionAverage: number;
  passRate: Record<PassKind, number>;
  blockValue: number;
}

const ROLE_WEIGHTS: Record<PlayerRole, RoleWeights> = {
  CENTRE_BACK: { chanceCreation: 0.7, duels: 1 },
  FULL_BACK: { chanceCreation: 1, duels: 1.05 },
  DEFENSIVE_MID: { chanceCreation: 0.8, duels: 1.05 },
  CENTRAL_MID: { chanceCreation: 1, duels: 1 },
  ATTACKING_MID: { chanceCreation: 1.2, duels: 1.05 },
  WINGER: { chanceCreation: 1.2, duels: 1.25 },
  STRIKER: { chanceCreation: 0.9, duels: 1.1 },
};

const TEAM_WEIGHTS: Record<RatingRole, TeamWeights> = {
  GOALKEEPER: { scored: 0.08, conceded: 0, cleanSheet: 0 },
  CENTRE_BACK: { scored: 0.12, conceded: 0.25, cleanSheet: 0.6 },
  FULL_BACK: { scored: 0.15, conceded: 0.22, cleanSheet: 0.5 },
  DEFENSIVE_MID: { scored: 0.15, conceded: 0.2, cleanSheet: 0.4 },
  CENTRAL_MID: { scored: 0.18, conceded: 0.14, cleanSheet: 0.15 },
  ATTACKING_MID: { scored: 0.2, conceded: 0.09, cleanSheet: 0.05 },
  WINGER: { scored: 0.2, conceded: 0.07, cleanSheet: 0.05 },
  STRIKER: { scored: 0.2, conceded: 0.06, cleanSheet: 0 },
};

export class MatchRatingService {
  private static readonly BASE_RATING = 6;
  private static readonly RATING_SLOPE = 0.7;
  private static readonly MAX_RATING = 10;
  private static readonly MIN_RATING = 4;
  private static readonly RED_CARD_DEDUCTION = 1.5;
  private static readonly PENALTY_CONCEDED_DEDUCTION = 0.3;
  private static readonly OFFSIDE_LINE_BONUS = 0.1;
  private static readonly OFFSIDE_LAST_DEFENDER_BONUS = 0.15;
  private static readonly MAX_GOALS_COUNTED = 6;

  private static readonly RESULT_VALUE = 0.25;
  private static readonly FULL_RESULT_MARGIN = 2;

  private static readonly SHOT_ON_TARGET_VALUE = 0.25;
  private static readonly TEAM_CHANCE_SHARE = 0.35;


  private static readonly UNLUCKY_CHANCE_SHARE = 0.3;
  private static readonly FORGIVENESS = 0.7;

  private static readonly MIN_ROLE_PEERS = 3;

  // --- Passing -----------------------------------------------------------
  private static readonly PASS_SURPLUS_VALUE = 0.02;
  private static readonly PASS_IMPACT_LIMIT = 0.6;
  private static readonly FALLBACK_PASS_RATE = 0.7;
  private static readonly PROXIMITY_TAKE_ON_VALUE = 0.05;

  // --- Defending ---------------------------------------------------------

  // Each interception above (or below) the average for the player's role.
  private static readonly INTERCEPTION_VALUE = 0.08;
  private static readonly INTERCEPTION_MIN = -0.6;
  private static readonly INTERCEPTION_MAX = 0.8;

  // A block is worth a goal's value times how often shots become goals.
  private static readonly GOAL_VALUE = 1.4;
  private static readonly FALLBACK_CONVERSION = 0.12;
  private static readonly BLOCK_VALUE_MIN = 0.15;
  private static readonly BLOCK_VALUE_MAX = 0.6;
  private static readonly GOALS_PREVENTED_CAP = 1.5;
  private static readonly SAVE_VALUE = 0.03;
  private static readonly CLEARANCE_VALUE = 0.03;
  private static readonly FAILED_CLEARANCE_SHOT_PENALTY = 0.03;

  private static getOnPitchPlayers(match: MatchState): Player[] {
    const activePlayers = (
      team: MatchState["homeTeam"],
      teamState: MatchState["homeTeamState"],
    ) =>
      team.players.filter((player) => {
        const state = teamState.playerStates[player.id];
        return state !== undefined && !state.sentOff;
      });

    return [
      ...activePlayers(match.homeTeam, match.homeTeamState),
      ...activePlayers(match.awayTeam, match.awayTeamState),
    ];
  }

  static ratePlayer(match: MatchState, playerId: string): PlayerMatchRating {
    const frozenRating = match.playerRatingSnapshots[playerId];
    if (frozenRating) return frozenRating;

    const player = this.getOnPitchPlayers(match).find(
      (candidate) => candidate.id === playerId,
    );

    if (!player) {
      throw new Error(`Player is not on the pitch: ${playerId}`);
    }

    const stats = match.statistics.players[playerId];
    if (!stats) {
      throw new Error(`Missing match statistics for player: ${playerId}`);
    }

    return this.calculatePlayerRating(
      match,
      player,
      stats,
      this.buildContext(match),
    );
  }

  static freezePlayer(match: MatchState, playerId: string): PlayerMatchRating {
    const frozenRating = match.playerRatingSnapshots[playerId];
    if (frozenRating) return frozenRating;

    const player = this.getOnPitchPlayers(match).find(
      (candidate) => candidate.id === playerId,
    );
    if (!player) {
      throw new Error(`Cannot freeze rating for off-pitch player: ${playerId}`);
    }

    const stats = match.statistics.players[playerId];
    if (!stats) {
      throw new Error(`Missing match statistics for player: ${playerId}`);
    }

    const rating = this.calculatePlayerRating(
      match,
      player,
      stats,
      this.buildContext(match),
    );
    match.playerRatingSnapshots[playerId] = rating;
    return rating;
  }

  static rateAll(match: MatchState): PlayerMatchRating[] {
    const context = this.buildContext(match);
    const ratings = Object.values(match.playerRatingSnapshots);

    for (const player of this.getOnPitchPlayers(match)) {
      if (match.playerRatingSnapshots[player.id]) continue;
      const stats = match.statistics.players[player.id];

      // One player without statistics must not stop everyone else being rated.
      if (!stats) continue;

      ratings.push(this.calculatePlayerRating(match, player, stats, context));
    }

    return ratings;
  }

  private static buildContext(match: MatchState): MatchContext {
    const interceptionTotals = new Map<
      PlayerRole,
      { players: number; interceptions: number }
    >();

    const passTotals = Object.fromEntries(
      PASS_KINDS.map((kind) => [kind, { attempted: 0, completed: 0 }]),
    ) as Record<PassKind, { attempted: number; completed: number }>;

    for (const player of this.getOnPitchPlayers(match)) {
      if (player.position === "GK") continue;

      const stats = match.statistics.players[player.id];
      if (!stats) continue;

      const role = PositionInfluenceService.getRole(player.position);
      const entry = interceptionTotals.get(role) ?? {
        players: 0,
        interceptions: 0,
      };

      entry.players++;
      entry.interceptions += stats.interceptions;
      interceptionTotals.set(role, entry);

      for (const kind of PASS_KINDS) {
        passTotals[kind].attempted += stats.passBreakdown[kind].attempted;
        passTotals[kind].completed += stats.passBreakdown[kind].completed;
      }
    }

    const interceptionAverage = new Map<
      PlayerRole,
      { average: number; players: number }
    >();
    let allInterceptions = 0;
    let allPlayers = 0;

    for (const [role, entry] of interceptionTotals) {
      interceptionAverage.set(role, {
        average: entry.interceptions / entry.players,
        players: entry.players,
      });
      allInterceptions += entry.interceptions;
      allPlayers += entry.players;
    }

    const passRate = Object.fromEntries(
      PASS_KINDS.map((kind) => [
        kind,
        passTotals[kind].attempted === 0
          ? this.FALLBACK_PASS_RATE
          : passTotals[kind].completed / passTotals[kind].attempted,
      ]),
    ) as Record<PassKind, number>;

    const shots = match.statistics.home.shots + match.statistics.away.shots;
    const goals = match.statistics.home.goals + match.statistics.away.goals;
    const conversion = shots > 0 ? goals / shots : this.FALLBACK_CONVERSION;

    return {
      interceptionAverage,
      outfieldInterceptionAverage:
        allPlayers === 0 ? 0 : allInterceptions / allPlayers,
      passRate,
      blockValue: this.clamp(
        this.GOAL_VALUE * conversion,
        this.BLOCK_VALUE_MIN,
        this.BLOCK_VALUE_MAX,
      ),
    };
  }

  private static calculatePlayerRating(
    match: MatchState,
    player: Player,
    stats: PlayerMatchStatistics,
    context: MatchContext,
  ): PlayerMatchRating {
    const isKeeper = player.position === "GK";
    const outfieldRole = isKeeper
      ? undefined
      : PositionInfluenceService.getRole(player.position);
    const role: RatingRole = outfieldRole ?? "GOALKEEPER";

    const isHome = match.homeTeam.players.some(
      (candidate) => candidate.id === player.id,
    );
    const own = isHome ? match.statistics.home : match.statistics.away;
    const opposition = isHome ? match.statistics.away : match.statistics.home;

    const attemptsOffTarget = Math.max(0, stats.shots - stats.shotsOnTarget);

    // Goals count in full. Shots on target are also credited as chances: the
    // goals they would normally produce, less the goals actually scored, so a
    // striker who hit the target six times and was denied is not rated like
    // one who never threatened.
    const chanceGoals =
      stats.shotsOnTarget * MatchRatingService.SHOT_ON_TARGET_VALUE;

    const unluckyCredit =
      Math.max(0, chanceGoals - stats.goals) *
      MatchRatingService.GOAL_VALUE *
      MatchRatingService.UNLUCKY_CHANCE_SHARE;

    const scoring =
      stats.goals * MatchRatingService.GOAL_VALUE +
      stats.shotsOnTarget * 0.05 +
      unluckyCredit -
      attemptsOffTarget * 0.03;

    const chanceCreation =
      stats.assists * 0.5 +
      Math.max(0, stats.chancesCreated - stats.assists) * 0.35;

    const passing = this.getPassingImpact(stats, context, isKeeper);

    const defending = outfieldRole
      ? this.getDefendingImpact(stats, outfieldRole, context)
      : 0;

    const duels = this.clamp(
      this.getDuelImpact(stats.duelBreakdown.TAKE_ON) +
        this.getDuelImpact(stats.duelBreakdown.SHIELD) +
        this.getHeavyTouchDribbleImpact(stats) +
        this.getProximityTakeOnImpact(stats),
      -1,
      1,
    );

    const goalkeeping = isKeeper
      ? this.getGoalkeepingImpact(stats)
      : 0;

    const teamResult = this.getTeamResult(role, own, opposition);

    const roleWeights = outfieldRole ? ROLE_WEIGHTS[outfieldRole] : undefined;

    const offsideImpact =
      stats.offsidesForced * MatchRatingService.OFFSIDE_LINE_BONUS +
      stats.offsidesAsLastDefender *
        MatchRatingService.OFFSIDE_LAST_DEFENDER_BONUS;
    const impact =
      (roleWeights
        ? scoring +
          chanceCreation * roleWeights.chanceCreation +
          passing +
          defending +
          duels * roleWeights.duels +
          teamResult
        : scoring +
          chanceCreation * 0.8 +
          passing * 0.5 +
          goalkeeping +
          teamResult) + offsideImpact;

    // Bad performances are softened a little; good ones are left alone.
    const finalImpact =
      impact < 0 ? impact * MatchRatingService.FORGIVENESS : impact;
    const rating =
      this.toRating(finalImpact) -
      (stats.redCards > 0 ? MatchRatingService.RED_CARD_DEDUCTION : 0) -
      stats.penaltiesConceded *
        MatchRatingService.PENALTY_CONCEDED_DEDUCTION;

    return {
      playerId: player.id,
      playerName: player.name,
      position: player.position,
      role,
      rating,
      impact: this.round(finalImpact, 2),
      components: {
        scoring: this.round(scoring, 2),
        chanceCreation: this.round(chanceCreation, 2),
        passing: this.round(passing, 2),
        defending: this.round(defending, 2),
        duels: this.round(duels, 2),
        goalkeeping: this.round(goalkeeping, 2),
        teamResult: this.round(teamResult, 2),
      },
    };
  }

  // Goals scored and conceded, a clean sheet, and the result itself. Every
  // role is affected, by different amounts.
  private static getTeamResult(
    role: RatingRole,
    own: TeamStatistics,
    opposition: TeamStatistics,
  ): number {
    const weights = TEAM_WEIGHTS[role];
    const cap = MatchRatingService.MAX_GOALS_COUNTED;
    const share = MatchRatingService.TEAM_CHANCE_SHARE;
    const shotValue = MatchRatingService.SHOT_ON_TARGET_VALUE;

    // Each side's goals are blended with the goals its chances deserved, so
    // the scoreline counts for most but not all of the team result.
    const scored =
      own.goals + share * (own.shotsOnTarget * shotValue - own.goals);
    const conceded =
      opposition.goals +
      share * (opposition.shotsOnTarget * shotValue - opposition.goals);

    // The win/loss bonus grows with the margin, up to FULL_RESULT_MARGIN.
    const resultValue =
      MatchRatingService.RESULT_VALUE *
      this.clamp(
        role === "GOALKEEPER"
          ? Math.sign(own.goals - opposition.goals)
          : (scored - conceded) / MatchRatingService.FULL_RESULT_MARGIN,
        -1,
        1,
      );

    return (
      Math.min(scored, cap) * weights.scored -
      Math.min(conceded, cap) * weights.conceded +
      // A clean sheet is a fact, so it uses the goals actually conceded.
      (opposition.goals === 0 ? weights.cleanSheet : 0) +
      resultValue
    );
  }

  // Completed passes above what the match average would give for the same
  // number of attempts of each type. Hard passes (crosses) are expected to
  // complete less often, and volume alone earns nothing. Keepers are judged
  // on short passes only, because a punt is not a pass to a teammate.
  private static getPassingImpact(
    stats: PlayerMatchStatistics,
    context: MatchContext,
    isKeeper: boolean,
  ): number {
    const kinds: readonly PassKind[] = isKeeper ? ["SHORT"] : PASS_KINDS;

    let surplus = 0;

    for (const kind of kinds) {
      const record = stats.passBreakdown[kind];
      surplus += record.completed - record.attempted * context.passRate[kind];
    }

    return this.clamp(
      surplus * MatchRatingService.PASS_SURPLUS_VALUE,
      -MatchRatingService.PASS_IMPACT_LIMIT,
      MatchRatingService.PASS_IMPACT_LIMIT,
    );
  }

  private static getDefendingImpact(
    stats: PlayerMatchStatistics,
    role: PlayerRole,
    context: MatchContext,
  ): number {
    // Interceptions are judged against the average for the role, because
    // every defender and midfielder makes plenty and many come from a
    // receiver's poor touch rather than the defender's skill.
    const peers = context.interceptionAverage.get(role);
    const minPeers = MatchRatingService.MIN_ROLE_PEERS;

    // A role with only one or two players has little to be compared with, so
    // the outfield average stands in for the missing peers.
    const average = !peers
      ? stats.interceptions
      : peers.players >= minPeers
        ? peers.average
        : (peers.average * peers.players +
            context.outfieldInterceptionAverage * (minPeers - peers.players)) /
          minPeers;

    const interceptions = this.clamp(
      (stats.interceptions - average) * MatchRatingService.INTERCEPTION_VALUE,
      MatchRatingService.INTERCEPTION_MIN,
      MatchRatingService.INTERCEPTION_MAX,
    );

    const tackles = this.clamp(
      stats.tacklesWon * 0.25 +
        stats.tacklesLoose * 0.1 -
        stats.tacklesBeaten * 0.18,
      -1,
      1,
    );

    return (
      interceptions +
      tackles +
      stats.blocks * context.blockValue +
      stats.clearancesInOwnBox * MatchRatingService.CLEARANCE_VALUE -
      stats.clearanceShotsConceded *
        MatchRatingService.FAILED_CLEARANCE_SHOT_PENALTY
    );
  }

  private static getDuelImpact(
    duel: PlayerMatchStatistics["duelBreakdown"]["TAKE_ON"],
  ): number {
    return duel.kept * 0.18 - duel.dispossessed * 0.2 - duel.loose * 0.1;
  }

  private static getHeavyTouchDribbleImpact(
    stats: PlayerMatchStatistics,
  ): number {
    const attempts = stats.pressuredHeavyTouchAttempts;
    const wins = Math.min(attempts, stats.pressuredHeavyTouchWins);

    return wins * 0.18 - (attempts - wins) * 0.2;
  }

  private static getProximityTakeOnImpact(
    stats: PlayerMatchStatistics,
  ): number {
    return (
      stats.proximityTakeOnsWon - stats.proximityTakeOnsLost
    ) * MatchRatingService.PROXIMITY_TAKE_ON_VALUE;
  }

  // Saves above what the keeper was expected to make. Goals conceded and
  // clean sheets are handled in the team result, so they are not counted twice.
  private static getGoalkeepingImpact(stats: PlayerMatchStatistics): number {
    const goalsPrevented = this.clamp(
      stats.goalsPrevented,
      -MatchRatingService.GOALS_PREVENTED_CAP,
      MatchRatingService.GOALS_PREVENTED_CAP,
    );
    return (
      goalsPrevented +
      stats.saves * MatchRatingService.SAVE_VALUE +
      stats.interceptions * 0.03
    );
  }

  private static toRating(impact: number): number {
    const base = MatchRatingService.BASE_RATING;
    const range =
      impact >= 0
        ? MatchRatingService.MAX_RATING - base
        : base - MatchRatingService.MIN_RATING;

    const shaped =
      range * Math.tanh((impact * MatchRatingService.RATING_SLOPE) / range);

    return this.round(this.clamp(base + shaped, 0, 10), 1);
  }

  private static clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
  }

  private static round(value: number, digits: number): number {
    const factor = 10 ** digits;
    return Math.round(value * factor) / factor;
  }
}