import type {
  DecisionContext,
  DecisionPlayer,
  DecisionResult,
} from "../types/decision.types.js";
import type { Vector2D } from "../types/pitch.types.js";
import type { FormationSlot } from "../types/formation.types.js";
import type {
  GoalkeeperContext,
  GoalkeeperSaveType,
} from "../types/goalkeeper.types.js";
import type {
  MatchState,
  PlayingDirection,
  SetPieceRestart,
} from "../types/match.types.js";
import type { Player } from "../types/player.types.js";
import type { PlayerMatchState } from "../types/player-state.types.js";
import type { Team } from "../types/team.types.js";
import type { TeamMatchState } from "../types/team-state.types.js";
import { debugLog } from "../utils/debug-log.js";
import { PassPredictionStore } from "../utils/pass-prediction.store.js";
import { calculatePressure } from "../utils/pressure.utils.js";
import { DUEL_CONSTANTS } from "../constants/duel.constants.js";
import { DRIBBLE_CONSTANTS } from "../constants/dribble.constants.js";
import { INTERCEPTION_CONSTANTS } from "../constants/interception.constants.js";
import { PITCH_DIMENSIONS } from "../constants/pitch.constants.js";
import { RECEIVING_CONSTANTS } from "../constants/receiving.constants.js";
import { STAMINA_CONSTANTS } from "../constants/stamina.constants.js";
import { DIVE_CONSTANTS } from "../constants/goalkeeper-dive.constants.js";
import { ActionEngineService } from "./action-engine.service.js";
import { BallInteractionService } from "./ball-interaction.service.js";
import { BallPhysicsService } from "./ball-physics.service.js";
import { BallTrajectoryService } from "./ball-trajectory.service.js";
import { DecisionEngineService } from "./decision-engine.service.js";
import { DecisionPositionService } from "./decision-position.service.js";
import { GoalkeeperActionService } from "./goalkeeper-action.service.js";
import { GoalkeeperDecisionService } from "./goalkeeper-decision.service.js";
import { GoalkeeperDistributionService } from "./goalkeeper-distribution.service.js";
import { GoalkeeperPositioningService } from "./goalkeeper-positioning.service.js";
import { GoalkeeperPredictionService } from "./goalkeeper-prediction.service.js";
import type { PredictedShot } from "./goalkeeper-prediction.service.js";
import { GoalkeeperSaveExecutionService } from "./goalkeeper-save-execution.service.js";
import { GoalkeeperSaveService } from "./goalkeeper-save.service.js";
import { InterceptionService } from "./interception.service.js";
import { PassingService } from "./passing.service.js";
import { PitchService } from "./pitch.service.js";
import { ReceivingService } from "./receiving.service.js";
import { ShootingService } from "./shooting.service.js";
import { MatchStatisticsService } from "./match-statistics.service.js";
import { MatchRatingService } from "./match-rating.service.js";
import type {
  KeeperShotOutcome,
  PassFailureReason,
  PassKind,
} from "../types/statistics.types.js";
import type {
  ShotTechnique,
  ShotType,
} from "../types/shooting.types.js";
import { FormationPositioningService } from "./formation-positioning.service.js";
import { TacticsService } from "./tactics.service.js";
import { TackleDuelService } from "./tackle-duel.service.js";
import type { DuelOutcome } from "./tackle-duel.service.js";
import { chooseCarryTarget } from "../utils/carry-direction.util.js";
import { ShotBlockService } from "./shot-block.service.js";
import type { BlockOpportunity } from "../types/decision.types.js";
import { WorkRateService } from "./work-rate.service.js";
import { PositionInfluenceService } from "./position-influence.service.js";
import { CrossingService } from "./crossing.service.js";
import { CrossEvaluationService } from "./cross-evaluation.service.js";
import { AerialDuelService } from "./aerial-duel.service.js";
import { RefereeService } from "./referee.service.js";
import { FoulRestartService } from "./foul-restart.service.js";
import { OffsideService } from "./offside.service.js";
import type { OffsideCandidateSnapshot } from "./offside.service.js";
import { ExpectedGoalsService } from "./expected-goals.service.js";
import { PostShotXgService } from "./post-shot-xg.service.js";
import { ClearanceService } from "./clearance.service.js";
import { DictateTempoService } from "./dictate-tempo.service.js";
import { CreatorTraitService } from "./creator-trait.service.js";
import { DeepLongBallService } from "./deepLongBall.service.js";
import { OffsideTrapService } from "./offside-trap.service.js";
import { PlayerTraitService } from "./player-traits.service.js";
import { CornerKickService } from "./corner-kick.service.js";


interface PendingPass {
  passerId: string;
  receiverId: string | null;
  teamId: string;
  tick: number;
  kind: PassKind;
  counted: boolean;
  miscontrolledPlayerIds: Set<string>;
  predicted?: number | undefined;
  offsideCandidates?: Map<string, OffsideCandidateSnapshot> | undefined;
}

interface PendingHeavyTouchRecovery {
  carrierId: string;
  teamId: string;
  expiresAt: number;
}

interface PendingTakeOn {
  carrierId: string;
  teamId: string;
  defenderId: string;
  expiresAt: number;
  counted: boolean;
}

interface PendingShot {
  assistPlayerId: string | null;
  shooterId: string;
  teamId: string;
  tick: number;
  onTarget: boolean;
  xg: number;
  xgot?: number;
  keeperDived?: boolean;
  firstDiveGap?: number;
  rollChance?: number;
  rollSucceeded?: boolean;
  shotDistance?: number;
  keeperOut?: number;
  isPenalty?: boolean;
}

interface PendingClearance {
  playerId: string;
  teamId: string;
  tick: number;
}

interface FailedClearance {
  teamId: string;
  tick: number;
}

interface LastCompletedPass {
  passerId: string;
  receiverId: string;
  teamId: string;
  tick: number;
}

interface PlannedAction {
  team: Team;
  teamState: TeamMatchState;
  player: Player;
  state: PlayerMatchState;
  context: DecisionContext;
  decision: DecisionResult;
}

const ON_BALL_ACTIONS: ReadonlyArray<DecisionResult["action"]> = [
  "PASS",
  "THROUGH_BALL",
  "LONG_BALL",
  "CROSS",
  "SHOOT",
  "CLEAR",
  "DRIBBLE",
  "HOLD_BALL",
];

export class MatchActionService {
  private static readonly PASS_RECORD_RATE = 0.65;
  private static readonly RELEASE_LOCKOUT_TICKS = 10;
  private static readonly PASSER_EXCLUSION_TICKS = 30;
  private static readonly TACKLE_COOLDOWN_TICKS = 120;
  
  private static readonly OPPONENT_CONTEST_SCALE = 0.3;
  private static readonly POSSESSION_SHIELD_TICKS = 15;
  private static readonly MIN_HOLD_TICKS = 120;
  private static readonly PRESSURE_HOLD_TICKS = 10;
  private static readonly MIN_HOLD_FLOOR_TICKS = 6;
  private static readonly SHOT_ERROR_BASE = 0.3;
  private static readonly SHOT_ERROR_PER_METRE = 0.015;
  private static readonly SHOT_ERROR_UNSKILLED = 0.2;
  private static readonly SHOT_ERROR_PRESSURE = 0.12;
  private static readonly SHOT_ERROR_LIMIT = 1.0;
  private static readonly SHOT_MIN_HOLD_TICKS = 6; // 0.3 s
  private static readonly CLEAR_MIN_HOLD_TICKS = 6;
  private static readonly CLEARANCE_RETENTION_TICKS = 60;
  private static readonly CLEARANCE_SHOT_WINDOW_TICKS = 100;
  private static readonly FREE_KICK_WALL_DISTANCE = 9.15;
  private static readonly FREE_KICK_WALL_RANGE = 32;

  private static readonly PASS_GRACE_TICKS = 6;
  private static readonly PASS_GRACE_RADIUS = 3;
  private static readonly MAX_OFFSIDE_PASS_AGE_TICKS = 60;

  private static readonly ASSIST_WINDOW_TICKS = 200;
  private static readonly SHOT_WINDOW_TICKS = 200;
  private static readonly ALLOW_NON_SHOT_GOALS = false;
  private readonly possessionOrigins = new Map<string, Vector2D>();

  private readonly random: () => number;
  private readonly onPassCompleted:
    | ((teamId: string) => void)
    | undefined;
  private readonly decisionEngine = new DecisionEngineService();
  private readonly dictateTempo = new DictateTempoService();
  private readonly offsideTrap: OffsideTrapService;
  private readonly actionEngine = new ActionEngineService();
  private readonly ballInteraction = new BallInteractionService();
  private readonly ballPhysics = new BallPhysicsService();
  private readonly trajectory = new BallTrajectoryService(this.ballPhysics);
  private readonly passing: PassingService;
  private readonly receiving: ReceivingService;
  private readonly shooting: ShootingService;
  private readonly crossing: CrossingService;
  private readonly crossEvaluation = new CrossEvaluationService();
  private readonly aerialDuel: AerialDuelService;
  private readonly interception: InterceptionService;
  private readonly shotBlock: ShotBlockService;
  private blockOpportunities = new Map<string, BlockOpportunity>();
  private readonly goalkeeperPositioning = new GoalkeeperPositioningService();
  private readonly goalkeeperPrediction = new GoalkeeperPredictionService(
    this.trajectory,
  );
  private readonly goalkeeperDecision = new GoalkeeperDecisionService(
    this.goalkeeperPositioning,
    this.goalkeeperPrediction,
  );
  private readonly goalkeeperAction = new GoalkeeperActionService();
  private readonly goalkeeperDistribution = new GoalkeeperDistributionService();

  private readonly goalkeeperSave: GoalkeeperSaveService;
  private readonly tackleDuel: TackleDuelService;
  private readonly goalkeeperSaveExecution = new GoalkeeperSaveExecutionService(
    this.ballInteraction,
  );
  private readonly pendingPasses = new Map<string, PendingPass>();
  private readonly pendingClearances = new Map<string, PendingClearance>();
  private readonly failedClearances = new Map<string, FailedClearance>();
  private readonly cornerRuns = new Map<
    string,
    { until: number; targets: Map<string, Vector2D> }
  >();
  private readonly contestTicks = new Map<string, number>();
  private readonly pendingShots = new Map<string, PendingShot>();
  private readonly releaseLockouts = new Map<string, number>();
  private readonly tackleCooldowns = new Map<string, number>();
  private readonly possessionShields = new Map<string, number>();
  private readonly possessionStarts = new Map<string, number>();
  private readonly pendingHeavyTouchRecoveries = new Map<
    string,
    PendingHeavyTouchRecovery
  >();
  private readonly pendingTakeOns = new Map<
    string,
    Map<string, PendingTakeOn>
  >();
  private readonly waitingToRelease = new Set<string>();
  private lastHolderId: string | null = null;
  private readonly positionService = new DecisionPositionService();
  private readonly lastCompletedPasses = new Map<string, LastCompletedPass>();
  private readonly referee: RefereeService;

  // One save roll per shot, remembered per goalkeeper.
  private readonly saveRolls = new Map<
    string,
    { key: string; successful: boolean }
  >();

  constructor(
    random: () => number = Math.random,
    onPassCompleted?: (teamId: string) => void,
  ) {
    this.random = random;
    this.onPassCompleted = onPassCompleted;
    this.offsideTrap = new OffsideTrapService(random);
    this.referee = new RefereeService(random);
    this.passing = new PassingService(this.ballInteraction, random);
    this.receiving = new ReceivingService(this.ballInteraction, random);
    this.shooting = new ShootingService(this.ballInteraction, random);
    this.crossing = new CrossingService(
      this.trajectory,
      this.ballInteraction,
      random,
    );
    this.aerialDuel = new AerialDuelService(random);
    this.goalkeeperSave = new GoalkeeperSaveService(random);
    this.shotBlock = new ShotBlockService(this.trajectory, random);
    this.tackleDuel = new TackleDuelService(random);
    this.interception = new InterceptionService(
      this.ballInteraction,
      this.trajectory,
      random,
    );
  }

  update(match: MatchState, deltaTime: number): MatchState {
    if (match.restart) {
      this.pendingTakeOns.delete(match.id);
      this.pendingHeavyTouchRecoveries.delete(match.id);
      this.positionPlayersForRestart(match, match.restart);
      if (this.isRestartSetupComplete(match, match.restart)) {
        this.takeRestart(match);
      }
      this.updatePossessionFlags(match);
      return match;
    }

    this.resolvePendingHeavyTouchRecovery(
      match,
      match.ball.possessionPlayerId,
    );
    this.resolvePendingTakeOns(match);

    this.updateControlledBall(match);
    if (match.restart) {
      this.pendingTakeOns.delete(match.id);
      this.updatePossessionFlags(match);
      this.trackPossessionChange(match);
      return match;
    }

    const previousBallPosition = { ...match.ball.position };
    const previousBallHeight = match.ball.height;

    this.ballPhysics.update(match.ball, deltaTime);
    this.resolveShotBlocks(match, previousBallPosition, previousBallHeight);
    // Goalkeepers run in a random order so neither side always goes first.
    const keepers: Array<() => void> = [
      () =>
        this.updateGoalkeeper(
          match,
          match.homeTeam,
          match.homeTeamState,
          match.awayTeam,
          match.awayTeamState,
          match.homeDirection,
          deltaTime,
        ),
      () =>
        this.updateGoalkeeper(
          match,
          match.awayTeam,
          match.awayTeamState,
          match.homeTeam,
          match.homeTeamState,
          match.awayDirection,
          deltaTime,
        ),
    ];
    this.shuffle(keepers);
    for (const run of keepers) run();
    this.invalidateOffsideCandidatesAfterOpponentTouch(match);

    this.receiveFreeBall(match);
    if (match.restart) {
      this.updatePossessionFlags(match);
      this.trackPossessionChange(match);
      return match;
    }
    this.assessShotBlocks(match);
    const planned: PlannedAction[] = [
      ...this.planOutfieldActions(
        match,
        match.homeTeam,
        match.homeTeamState,
        match.awayTeam,
        match.awayTeamState,
        match.homeDirection,
      ),
      ...this.planOutfieldActions(
        match,
        match.awayTeam,
        match.awayTeamState,
        match.homeTeam,
        match.homeTeamState,
        match.awayDirection,
      ),
    ];

    this.shuffle(planned);
    for (const action of planned) {
      if (match.restart) break;
      this.executeDecision(
        match,
        action.team,
        action.teamState,
        action.player,
        action.state,
        action.context,
        action.decision,
      );
    }

    if (!match.restart) {
      this.maybeApplyHeavyTouch(match, deltaTime);
      this.resolvePitchBoundary(
        match,
        previousBallPosition,
        previousBallHeight,
      );
    }

    this.updatePossessionFlags(match);
    this.trackPossessionChange(match);
    this.resolvePendingHeavyTouchRecovery(
      match,
      match.ball.possessionPlayerId,
    );
    this.updateTakeOnAttempts(match);

    return match;
  }

  // Fisher-Yates shuffle using the seeded random, so runs stay reproducible.
  private shuffle<T>(items: T[]): void {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [items[i], items[j]] = [items[j]!, items[i]!];
    }
  }

  private lockOut(match: MatchState, playerId: string): void {
    this.releaseLockouts.set(
      playerId,
      match.tick + MatchActionService.RELEASE_LOCKOUT_TICKS,
    );
  }

  private isLockedOut(match: MatchState, playerId: string): boolean {
    return (this.releaseLockouts.get(playerId) ?? 0) > match.tick;
  }

  private isOwnPassInFlight(match: MatchState, playerId: string): boolean {
    const pending = this.pendingPasses.get(match.id);

    return (
      pending !== undefined &&
      pending.passerId === playerId &&
      match.tick - pending.tick < MatchActionService.PASSER_EXCLUSION_TICKS
    );
  }

  private grantPossessionShield(match: MatchState, playerId: string): void {
    this.possessionStarts.set(playerId, match.tick);
    this.possessionShields.set(
      playerId,
      match.tick + MatchActionService.POSSESSION_SHIELD_TICKS,
    );
    const holder = this.findPlayer(match, playerId);
    if (holder) this.possessionOrigins.set(playerId, { ...holder.state.position });
  }

  private getShotDefenders(match: MatchState, shot: PendingShot) {
  const home = shot.teamId === match.homeTeam.id;
  const team = home ? match.awayTeam : match.homeTeam;
  const state = home ? match.awayTeamState : match.homeTeamState;
  const direction = home ? match.awayDirection : match.homeDirection;

  return {
    team,
    ownGoalX: direction === "LEFT_TO_RIGHT" ? 0 : PITCH_DIMENSIONS.length,
    defenders: this.getDecisionPlayers(team, state).filter(
      ({ player }) => player.position !== "GK",
    ),
  };
}

private isShotLive(match: MatchState): boolean {
    const shot = this.pendingShots.get(match.id);
    if (!shot || match.ball.possessionPlayerId !== null) return false;
    return (
      match.tick - shot.tick <= 40 &&
      Math.hypot(match.ball.velocity.x, match.ball.velocity.y) > 8
    );
  }

  private assessShotBlocks(match: MatchState): void {
  this.blockOpportunities = new Map();

  const shot = this.pendingShots.get(match.id);
  if (!shot || match.ball.possessionPlayerId !== null) return;
  if (match.tick - shot.tick > MatchActionService.SHOT_WINDOW_TICKS) return;

  const { ownGoalX, defenders } = this.getShotDefenders(match, shot);
  this.blockOpportunities = this.shotBlock.assess(match.ball, shot, defenders, ownGoalX);
}

private resolveShotBlocks(match: MatchState, previousPosition: Vector2D, previousHeight: number): void {
  const shot = this.pendingShots.get(match.id);
  if (!shot || match.ball.possessionPlayerId !== null) return;
  if (match.tick - shot.tick > MatchActionService.SHOT_WINDOW_TICKS) return;

  const { team, defenders } = this.getShotDefenders(match, shot);

  const blocker = this.shotBlock.resolve(
    match.id, match.ball, previousPosition, previousHeight, shot, defenders,
    new Set(this.blockOpportunities.keys()),
  );
  if (!blocker) return; //debugLog("[block]");

  if (shot.isPenalty) this.resolvePenaltyOutcome(match, "BLOCKED");
  
  const d = this.shotBlock.computeDeflection(match.ball);
  this.ballInteraction.deflectBall(match.ball, d.direction, d.speed, d.verticalSpeed);
  MatchStatisticsService.recordBlock(match, blocker.player.id);
  this.setLastTouchTeamId(match, team.id);
  
  this.lockOut(match, blocker.player.id);
  this.pendingShots.delete(match.id);
  this.blockOpportunities = new Map();
}

  // True if the carrier has not held the ball long enough to release it yet.
  private mustKeepBall(
    match: MatchState,
    playerId: string,
    context: DecisionContext,
    maxHoldTicks?: number,
  ): boolean {
    const started = this.possessionStarts.get(playerId);
    if (started === undefined) return false;

    const holdTicks = this.getHoldTicks(context);

    return (
      match.tick - started <
      (maxHoldTicks === undefined ? holdTicks : Math.min(holdTicks, maxHoldTicks))
    );
  }

  private getHoldTicks(context: DecisionContext): number {
    const pressure = calculatePressure(
      context.player.state.position,
      context.opponents,
    );

    const relaxed = TacticsService.scaleHoldTicks(
      MatchActionService.MIN_HOLD_TICKS,
      context.tactics,
    );

    const blended =
      relaxed * (1 - pressure) +
      MatchActionService.PRESSURE_HOLD_TICKS * pressure;
    const calm =
      0.85 + (0.3 * context.player.player.attributes.composure) / 20;

    return Math.max(
      MatchActionService.MIN_HOLD_FLOOR_TICKS,
      Math.round(blended * calm),
    );
  }

  // Carry the ball forward a few metres while waiting to release it.
  private carryBall(
    player: Player,
    state: PlayerMatchState,
    context: DecisionContext,
  ): void {
    this.cancelRunningAction(player.id, state);
    const limits: Record<string, number> = {
    CB: 4, DM: 5, LB: 10, RB: 10, CM: 8,
  };
  const limit = limits[player.position] ?? Infinity;
  const origin = this.possessionOrigins.get(player.id);
  const carried = origin
    ? PitchService.getDistance(origin, state.position)
    : 0;

  if (
    carried >= limit &&
    calculatePressure(state.position, context.opponents) < 0.3
  ) {
    state.targetPosition = null;
    state.isMoving = false;
    state.currentAction = "IDLE";
    return;
  }
    state.targetPosition = chooseCarryTarget(
      state.position,
      this.positionService.getAttackSign(context.attackingDirection),
      context.goalPosition,
      context.opponents,
      `${player.id}:${Math.floor(context.tick / 10)}`,
    );

    state.isMoving = true;
    state.currentAction = "DRIBBLING";
  }

  private carryAndReassess(
    player: Player,
    state: PlayerMatchState,
    context: DecisionContext,
  ): void {
    this.carryBall(player, state, context);
    this.waitingToRelease.add(player.id);
    this.decisionEngine.invalidateDecision(player.id);
  }

  // True while a pass by the OTHER team has only just left the passer, so
  // this team's players cannot yet collect it.
  private isPassProtected(match: MatchState, teamId: string): boolean {
    const pending = this.pendingPasses.get(match.id);

    if (!pending || pending.teamId === teamId) return false;

    if (match.tick - pending.tick >= MatchActionService.PASS_GRACE_TICKS) {
      return false;
    }

    const passer = this.findPlayer(match, pending.passerId);
    if (!passer) return false;

    return (
      PitchService.getDistance(passer.state.position, match.ball.position) <
      MatchActionService.PASS_GRACE_RADIUS
    );
  }

  private isShielded(match: MatchState, playerId: string): boolean {
    return (this.possessionShields.get(playerId) ?? 0) > match.tick;
  }

  private mayContestPass(
  match: MatchState,
  playerId: string,
  teamId: string,
): boolean {
  const pending = this.pendingPasses.get(match.id);
  if (!pending || pending.teamId === teamId || pending.receiverId === playerId) {
    return true;
  }
  if (match.ball.height > INTERCEPTION_CONSTANTS.MAX_INTERCEPTION_HEIGHT) {
    return false;
  }

  const key = `${match.id}:${playerId}`;
  const last = this.contestTicks.get(key);
  const speed = Math.hypot(match.ball.velocity.x, match.ball.velocity.y);
  const isLoose = speed < 5 || pending.miscontrolledPlayerIds.size > 0;

  // Loose ball: retry every 8 ticks. Moving pass: one attempt only.
  if (
    last !== undefined &&
    (isLoose ? match.tick - last < 8 : last >= pending.tick)
  ) {
    return false;
  }

  this.contestTicks.set(key, match.tick);
  return true;
}

  private contestScale(match: MatchState, teamId: string): number {
    const pending = this.pendingPasses.get(match.id);

    return pending && pending.teamId !== teamId
      ? MatchActionService.OPPONENT_CONTEST_SCALE
      : 1;
  }

  private clearPassContestTicks(matchId: string): void {
    const prefix = `${matchId}:`;
    for (const key of this.contestTicks.keys()) {
      if (key.startsWith(prefix)) this.contestTicks.delete(key);
    }
  }

  private trackPossessionChange(match: MatchState): void {
    const holder = match.ball.possessionPlayerId;
    this.resolvePendingClearance(match, holder);

    if (holder !== this.lastHolderId) {
      if (this.lastHolderId !== null) {
        this.waitingToRelease.delete(this.lastHolderId);
      }
       if (this.lastHolderId !== null) {
              const previous = this.findPlayer(match, this.lastHolderId);
              const origin = this.possessionOrigins.get(this.lastHolderId);

              if (previous && origin) {
                MatchStatisticsService.recordCarry(
                  match,
                  this.lastHolderId,
                  PitchService.getDistance(origin, previous.state.position),
                );
              }
            };
      if (holder !== null) {
        const lastPass = this.lastCompletedPasses.get(match.id);
        const holderTeamId = this.getPlayerTeamId(match, holder);

        // Preserve the pass only if this is the receiver who completed it.
        const isExpectedReceiver =
          lastPass?.receiverId === holder &&
          lastPass.teamId === holderTeamId;

        if (!isExpectedReceiver) {
          this.lastCompletedPasses.delete(match.id);
        }

        // Someone controlling the ball means the shot is over (saved,
        // blocked or rebounded), so it can no longer score.
        const pendingShot = this.pendingShots.get(match.id);
        if (pendingShot?.isPenalty) {
          this.resolvePenaltyOnPossession(match, pendingShot, holder);
        }
        this.pendingShots.delete(match.id);

        this.grantPossessionShield(match, holder);
      }

      this.lastHolderId = holder;
    }
  }

  private resolvePendingClearance(
    match: MatchState,
    holderId: string | null,
  ): void {
    const pending = this.pendingClearances.get(match.id);
    if (!pending) return;

    const age = match.tick - pending.tick;
    if (match.restart) {
      if (match.restart.type === "THROW_IN") {
    if (match.restart.teamId === pending.teamId) {
      MatchStatisticsService.recordClearanceWon(match, pending.playerId);
    } else {
      MatchStatisticsService.recordClearanceFailed(match, pending.playerId);
    }
  }
      this.pendingClearances.delete(match.id);
      return;
    }

    if (holderId !== null) {
      const holderTeamId = this.getPlayerTeamId(match, holderId);
      if (
        holderTeamId === pending.teamId &&
        age <= MatchActionService.CLEARANCE_RETENTION_TICKS
      ) {
        MatchStatisticsService.recordClearanceWon(match, pending.playerId);
      } else if (holderTeamId !== pending.teamId) {
        MatchStatisticsService.recordClearanceFailed(match, pending.playerId);
        this.failedClearances.set(pending.playerId, {
          teamId: pending.teamId,
          tick: match.tick,
        });
      }
      this.pendingClearances.delete(match.id);
      return;
    }

    if (age > MatchActionService.CLEARANCE_RETENTION_TICKS) {
      this.pendingClearances.delete(match.id);
    }
  }

  private maybeApplyHeavyTouch(match: MatchState, deltaTime: number): void {
    const playerId = match.ball.possessionPlayerId;
    if (!playerId) return;

    const carrier = this.findPlayer(match, playerId);
    if (
      !carrier ||
      carrier.state.currentAction !== "DRIBBLING" ||
      carrier.state.currentSpeed <=
        DRIBBLE_CONSTANTS.HEAVY_TOUCH_MIN_CARRIER_SPEED ||
      this.isShielded(match, playerId)
    ) {
      return;
    }

    const teamId = this.getPlayerTeamId(match, playerId);
    const nearestOpponent = this.getNearestOpponent(
      match,
      teamId,
      carrier.state.position,
    );
    const nearestOpponentDistance = nearestOpponent
      ? PitchService.getDistance(
          carrier.state.position,
          nearestOpponent.state.position,
        )
      : Infinity;
    const underPressure =
      nearestOpponentDistance <
      DRIBBLE_CONSTANTS.HEAVY_TOUCH_PRESSURE_DISTANCE;
    const pressureRateMultiplier =
      PositionInfluenceService.getRole(carrier.player.position) === "WINGER"
        ? DRIBBLE_CONSTANTS.WINGER_HEAVY_TOUCH_PRESSURE_MULTIPLIER
        : 1;
    const skill = Math.max(
      0,
      Math.min(
        1,
        (carrier.player.attributes.dribbling * 0.5 +
          carrier.player.attributes.ballControl * 0.5) /
          20,
      ),
    );
    const ratePerSecond =
      (DRIBBLE_CONSTANTS.HEAVY_TOUCH_BASE_RATE +
        Math.max(
          0,
          carrier.state.currentSpeed -
            DRIBBLE_CONSTANTS.HEAVY_TOUCH_SPEED_THRESHOLD,
        ) *
          DRIBBLE_CONSTANTS.HEAVY_TOUCH_SPEED_RATE +
        (underPressure
          ? DRIBBLE_CONSTANTS.HEAVY_TOUCH_PRESSURE_RATE *
            pressureRateMultiplier
          : 0)) *
      (DRIBBLE_CONSTANTS.HEAVY_TOUCH_SKILL_OFFSET - skill);

    if (this.random() >= Math.min(1, ratePerSecond * deltaTime)) return;

    MatchStatisticsService.recordHeavyTouch(match, playerId);
    const waitingToRelease = this.waitingToRelease.has(playerId);
    if (underPressure && !waitingToRelease) {
      MatchStatisticsService.recordPressuredHeavyTouchAttempt(match, playerId);
      this.pendingHeavyTouchRecoveries.set(match.id, {
        carrierId: playerId,
        teamId,
        expiresAt:
          match.tick + DRIBBLE_CONSTANTS.PRESSURED_DRIBBLE_RECOVERY_TICKS,
      });
    }
    if (waitingToRelease) {
      this.discardPendingTakeOn(match.id, playerId);
    }
    if (
      nearestOpponent &&
      nearestOpponentDistance <
        DRIBBLE_CONSTANTS.HEAVY_TOUCH_ATTEMPT_DISTANCE &&
      !waitingToRelease
    ) {
      this.registerTakeOnEvent(
        match,
        playerId,
        nearestOpponent.player.id,
      );
    }

    const spread =
      (this.random() - 0.5) *
      (DRIBBLE_CONSTANTS.HEAVY_TOUCH_SPREAD_BASE +
        (1 - skill) * DRIBBLE_CONSTANTS.HEAVY_TOUCH_SPREAD_SKILL_RANGE);
    const direction = carrier.state.direction + spread;
    const speed =
      DRIBBLE_CONSTANTS.HEAVY_TOUCH_BALL_SPEED_MIN +
      this.random() * DRIBBLE_CONSTANTS.HEAVY_TOUCH_BALL_SPEED_RANGE;

    this.ballInteraction.deflectBall(match.ball, direction, speed);
    this.setLastTouchTeamId(match, teamId);
    this.lockOut(match, playerId);
    this.cancelRunningAction(playerId, carrier.state);
    carrier.state.targetPosition = null;
    carrier.state.currentAction = "IDLE";
  }

  private getNearestOpponent(
    match: MatchState,
    teamId: string,
    position: Vector2D,
  ): DecisionPlayer | null {
    const opponents =
      teamId === match.homeTeam.id
        ? this.getDecisionPlayers(match.awayTeam, match.awayTeamState)
        : this.getDecisionPlayers(match.homeTeam, match.homeTeamState);

    let nearest: DecisionPlayer | null = null;
    let nearestDistance = Infinity;

    for (const opponent of opponents) {
      const distance = PitchService.getDistance(
        position,
        opponent.state.position,
      );
      if (distance < nearestDistance) {
        nearest = opponent;
        nearestDistance = distance;
      }
    }

    return nearest;
  }

  private resolvePendingHeavyTouchRecovery(
    match: MatchState,
    holderId: string | null,
  ): void {
    const pending = this.pendingHeavyTouchRecoveries.get(match.id);
    if (!pending) return;

    if (match.restart) {
      this.pendingHeavyTouchRecoveries.delete(match.id);
      return;
    }

    if (match.tick > pending.expiresAt) {
      this.pendingHeavyTouchRecoveries.delete(match.id);
      return;
    }

    if (holderId === null) return;

    if (this.getPlayerTeamId(match, holderId) === pending.teamId) {
      MatchStatisticsService.recordPressuredHeavyTouchWin(
        match,
        pending.carrierId,
      );
    }

    this.pendingHeavyTouchRecoveries.delete(match.id);
  }

  private updateTakeOnAttempts(match: MatchState): void {
    this.resolvePendingTakeOns(match);

    const carrierId = match.ball.possessionPlayerId;
    if (!carrierId || this.waitingToRelease.has(carrierId)) return;

    const carrier = this.findPlayer(match, carrierId);
    if (!carrier || carrier.state.currentAction !== "DRIBBLING") return;

    const teamId = this.getPlayerTeamId(match, carrierId);
    const defender = this.findTakeOnDefender(match, carrier, teamId);
    if (!defender) return;

    const attempts = this.getPendingTakeOns(match.id);
    if (attempts.has(carrierId)) return;

    attempts.set(carrierId, {
      carrierId,
      teamId,
      defenderId: defender.player.id,
      expiresAt:
        match.tick + DRIBBLE_CONSTANTS.TAKE_ON_ATTEMPT_WINDOW_TICKS,
      counted: false,
    });
  }

  private resolvePendingTakeOns(match: MatchState): void {
    const attempts = this.pendingTakeOns.get(match.id);
    if (!attempts) return;

    if (match.restart) {
      this.pendingTakeOns.delete(match.id);
      return;
    }

    for (const [carrierId, pending] of attempts) {
      if (match.tick > pending.expiresAt) {
        attempts.delete(carrierId);
        continue;
      }

      const carrier = this.findPlayer(match, carrierId);
      if (
        this.waitingToRelease.has(carrierId) ||
        carrier?.state.currentAction === "PASSING" ||
        carrier?.state.currentAction === "SHOOTING"
      ) {
        attempts.delete(carrierId);
        continue;
      }

      const holderId = match.ball.possessionPlayerId;
      if (holderId !== null) {
        const holderTeamId = this.getPlayerTeamId(match, holderId);
        if (holderTeamId !== pending.teamId) {
          const proximityOnly = !pending.counted;
          this.countTakeOnAttempt(match, pending);
          if (proximityOnly) {
            MatchStatisticsService.recordProximityTakeOnResult(
              match,
              carrierId,
              false,
            );
          }
          attempts.delete(carrierId);
          continue;
        }
        if (holderId !== carrierId) {
          attempts.delete(carrierId);
          continue;
        }
      }

      const defender = this.findPlayer(match, pending.defenderId);
      if (!carrier || !defender) {
        attempts.delete(carrierId);
        continue;
      }

      if (
        holderId === carrierId &&
        !this.waitingToRelease.has(carrierId) &&
        this.isDefenderBeaten(match, carrier, defender, pending.teamId)
      ) {
        const proximityOnly = !pending.counted;
        this.countTakeOnAttempt(match, pending);
        if (proximityOnly) {
          MatchStatisticsService.recordProximityTakeOnResult(
            match,
            carrierId,
            true,
          );
        }
        MatchStatisticsService.recordDribbleWin(match, carrierId);
        attempts.delete(carrierId);
        continue;
      }

      if (
        holderId === carrierId &&
        this.waitingToRelease.has(carrierId)
      ) {
        attempts.delete(carrierId);
        continue;
      }

      if (this.hasDefenderBackedOff(match, carrier, defender, pending.teamId)) {
        attempts.delete(carrierId);
      }
    }

    if (attempts.size === 0) this.pendingTakeOns.delete(match.id);
  }

  private findTakeOnDefender(
    match: MatchState,
    carrier: DecisionPlayer,
    teamId: string,
  ): DecisionPlayer | null {
    const opponents =
      teamId === match.homeTeam.id
        ? this.getDecisionPlayers(match.awayTeam, match.awayTeamState)
        : this.getDecisionPlayers(match.homeTeam, match.homeTeamState);
    const attackSign = this.getAttackSign(match, teamId);
    let nearest: DecisionPlayer | null = null;
    let nearestDistance: number =
      DRIBBLE_CONSTANTS.TAKE_ON_ATTEMPT_DISTANCE;

    for (const opponent of opponents) {
      const dx = opponent.state.position.x - carrier.state.position.x;
      const dy = opponent.state.position.y - carrier.state.position.y;
      const distance = Math.hypot(dx, dy);
      if (distance > nearestDistance || dx * attackSign < 0) continue;

      const directionToDefender = Math.atan2(dy, dx);
      const directionDifference = Math.atan2(
        Math.sin(directionToDefender - carrier.state.direction),
        Math.cos(directionToDefender - carrier.state.direction),
      );
      if (
        Math.abs(directionDifference) >
        DRIBBLE_CONSTANTS.TAKE_ON_CONE_HALF_ANGLE
      ) {
        continue;
      }

      nearest = opponent;
      nearestDistance = distance;
    }

    return nearest;
  }

  private isDefenderBeaten(
    match: MatchState,
    carrier: DecisionPlayer,
    defender: DecisionPlayer,
    teamId: string,
  ): boolean {
    const attackSign = this.getAttackSign(match, teamId);
    return (
      (carrier.state.position.x - defender.state.position.x) * attackSign >
      DRIBBLE_CONSTANTS.TAKE_ON_BEAT_DISTANCE
    );
  }

  private hasDefenderBackedOff(
    match: MatchState,
    carrier: DecisionPlayer,
    defender: DecisionPlayer,
    teamId: string,
  ): boolean {
    const attackSign = this.getAttackSign(match, teamId);
    if (
      (defender.state.position.x - carrier.state.position.x) * attackSign < 0
    ) {
      return false;
    }

    const dx = defender.state.position.x - carrier.state.position.x;
    const dy = defender.state.position.y - carrier.state.position.y;
    const distance = Math.hypot(dx, dy);
    return distance > DRIBBLE_CONSTANTS.TAKE_ON_ATTEMPT_DISTANCE;
  }

  private getAttackSign(match: MatchState, teamId: string): 1 | -1 {
    const direction =
      teamId === match.homeTeam.id
        ? match.homeDirection
        : match.awayDirection;
    return this.positionService.getAttackSign(direction);
  }

  private registerTakeOnEvent(
    match: MatchState,
    carrierId: string,
    defenderId: string,
  ): PendingTakeOn {
    const attempts = this.getPendingTakeOns(match.id);
    let pending = attempts.get(carrierId);

    if (pending && pending.defenderId !== defenderId) {
      if (pending.counted) {
        pending.defenderId = defenderId;
      } else {
        attempts.delete(carrierId);
        pending = undefined;
      }
    }

    if (!pending) {
      pending = {
        carrierId,
        teamId: this.getPlayerTeamId(match, carrierId),
        defenderId,
        expiresAt:
          match.tick + DRIBBLE_CONSTANTS.TAKE_ON_ATTEMPT_WINDOW_TICKS,
        counted: false,
      };
      attempts.set(carrierId, pending);
    }

    pending.expiresAt =
      match.tick + DRIBBLE_CONSTANTS.TAKE_ON_ATTEMPT_WINDOW_TICKS;
    this.countTakeOnAttempt(match, pending);
    return pending;
  }

  private countTakeOnAttempt(
    match: MatchState,
    pending: PendingTakeOn,
  ): void {
    if (pending.counted) return;
    MatchStatisticsService.recordDribbleAttempt(match, pending.carrierId);
    pending.counted = true;
  }

  private getPendingTakeOns(matchId: string): Map<string, PendingTakeOn> {
    let attempts = this.pendingTakeOns.get(matchId);
    if (!attempts) {
      attempts = new Map();
      this.pendingTakeOns.set(matchId, attempts);
    }
    return attempts;
  }

  private discardPendingTakeOn(matchId: string, carrierId: string): void {
    const attempts = this.pendingTakeOns.get(matchId);
    if (!attempts) return;

    attempts.delete(carrierId);
    if (attempts.size === 0) this.pendingTakeOns.delete(matchId);
  }

  private resolveTakeOnDuel(
    match: MatchState,
    carrierId: string,
    defenderId: string,
    result: DuelOutcome["result"],
  ): void {
    this.registerTakeOnEvent(match, carrierId, defenderId);
    const attempts = this.pendingTakeOns.get(match.id);
    if (!attempts) return;

    if (result === "BEATEN") {
      MatchStatisticsService.recordDribbleWin(match, carrierId);
      attempts.delete(carrierId);
    } else if (result === "WON") {
      attempts.delete(carrierId);
    }

    if (attempts.size === 0) this.pendingTakeOns.delete(match.id);
  }

  private updateControlledBall(match: MatchState): void {
    const playerId = match.ball.possessionPlayerId;
    if (!playerId) return;

    const player = this.findPlayer(match, playerId);
    if (!player) {
      match.ball.possessionPlayerId = null;
      match.ball.possessionTeamId = null;
      return;
    }

    this.ballInteraction.updateControlledBall(player.state, match.ball);
    this.resolvePendingPass(match, playerId);
  }


  // this in testing didn't like the result so using shuffle for now 
  private reactionPriority(player: Player): number {
  const a = player.attributes;
  const base =
    a.anticipation * 0.35 +
    a.decisions * 0.25 +
    a.composure * 0.2 +
    a.concentration * 0.2; 
  return base + (this.random() - 0.5) * 12;
}

  private getPlayerTeamId(
    match: MatchState,
    playerId: string,
  ): string {
    return match.homeTeamState.playerStates[playerId]
      ? match.homeTeam.id
      : match.awayTeam.id;
  }

  private receiveFreeBall(match: MatchState): void {
    if (match.ball.possessionPlayerId !== null) return;
    const shotLive = this.isShotLive(match);
    if (!shotLive && this.resolveAerialContest(match)) return;

    const candidates = [
      ...this.getDecisionPlayers(match.homeTeam, match.homeTeamState),
      ...this.getDecisionPlayers(match.awayTeam, match.awayTeamState),
    ].filter(
      ({ player }) =>
        !(shotLive &&(player.position !== "GK" || this.pendingShots.get(match.id)?.isPenalty)) &&
        !this.isLockedOut(match, player.id) &&
        !this.isOwnPassInFlight(match, player.id) &&
        !this.isPassProtected(match, this.getPlayerTeamId(match, player.id)),
    );

    // Evaluate the closest players first, regardless of team.
    candidates.sort(
      (a, b) =>
        PitchService.getDistance(a.state.position, match.ball.position) -
        PitchService.getDistance(b.state.position, match.ball.position),
    );

    const chasers = new Set<string>();
    for (const team of [match.homeTeam, match.awayTeam]) {
      const count = TacticsService.resolve(team.tactics).pressChasers;

      candidates
        .filter(({ player }) => this.getPlayerTeamId(match, player.id) === team.id)
        .slice(0, count)
        .forEach(({ player }) => chasers.add(player.id));
    }

    const pendingPass = this.pendingPasses.get(match.id);
    if (pendingPass?.receiverId) chasers.add(pendingPass.receiverId);

    for (const { player, state } of candidates) {
      if (match.ball.possessionPlayerId !== null) return;

      const teamId = this.getPlayerTeamId(match, player.id);
      const inRange =
        PitchService.getDistance(state.position, match.ball.position) <=
        RECEIVING_CONSTANTS.RECEIVING_RADIUS;

      if (inRange && !this.mayContestPass(match, player.id, teamId)) continue;

      const receiveResult = this.receiving.attemptReceive(
        player,
        state,
        teamId,
        match.ball,
        chasers.has(player.id) && player.position !== "GK",
        this.contestScale(match, teamId),
      );

      if (receiveResult.outcome === "MISCONTROLLED") {
        const pending = this.pendingPasses.get(match.id);
        if (pending && !pending.miscontrolledPlayerIds.has(player.id)) {
          pending.miscontrolledPlayerIds.add(player.id);
          //debugLog(
          //  `[pass] receiver_miscontrol match=${match.id} tick=${match.tick} kind=${pending.kind} passer=${this.findPlayer(match, pending.passerId)?.player.name ?? pending.passerId} intendedReceiver=${pending.receiverId ? this.findPlayer(match, pending.receiverId)?.player.name ?? pending.receiverId : "unspecified"} player=${player.name} controlChance=${receiveResult.controlChance.toFixed(2)} distance=${receiveResult.distanceToBall.toFixed(2)}m ballSpeed=${Math.hypot(match.ball.velocity.x, match.ball.velocity.y).toFixed(2)}`,
          //);
        }
      }

      if (match.ball.possessionPlayerId === player.id) {
        if (this.resolvePendingPass(match, player.id)) return;
      }
    }
  }

  private resolveAerialContest(match: MatchState): boolean {
    const participants = [
      ...this.getDecisionPlayers(match.homeTeam, match.homeTeamState)
        .filter(({ player }) => player.position !== "GK")
        .map((participant) => ({ ...participant, teamId: match.homeTeam.id })),
      ...this.getDecisionPlayers(match.awayTeam, match.awayTeamState)
        .filter(({ player }) => player.position !== "GK")
        .map((participant) => ({ ...participant, teamId: match.awayTeam.id })),
    ].filter(
      ({ player }) =>
        !this.isLockedOut(match, player.id) &&
        !this.isOwnPassInFlight(match, player.id),
    );
    const result = this.aerialDuel.resolveContest(participants, match.ball);
    if (!result) return false;

    const { winner, contactHeight } = result;
    const isHome = winner.teamId === match.homeTeam.id;
    const team = isHome ? match.homeTeam : match.awayTeam;
    const teamState = isHome ? match.homeTeamState : match.awayTeamState;
    const opponents = isHome ? match.awayTeam : match.homeTeam;
    const opponentState = isHome ? match.awayTeamState : match.homeTeamState;
    const direction = isHome ? match.homeDirection : match.awayDirection;
    const context = this.createDecisionContext(
      match,
      winner.player,
      winner.state,
      team,
      teamState,
      opponents,
      opponentState,
      direction,
    );

    winner.state.currentAction = "JUMPING";

    if (result.controlled) {
      this.ballInteraction.assignPossession(
        winner.player.id,
        winner.teamId,
        match.ball,
      );
      this.ballInteraction.updateControlledBall(winner.state, match.ball);
      this.grantPossessionShield(match, winner.player.id);
      winner.state.currentAction = "IDLE";
      if (this.resolvePendingPass(match, winner.player.id)) return true;
      return true;
    }

    const distanceToGoal = PitchService.getDistance(
      winner.state.position,
      context.goalPosition,
    );
    const insideHeadingRange =
      distanceToGoal <= 18 &&
      Math.abs(winner.state.position.y - context.goalPosition.y) <= 12;

    const ownGoal = {
      x: PITCH_DIMENSIONS.length - context.goalPosition.x,
      y: PITCH_DIMENSIONS.width / 2,
    };
    const isClearance =
      !insideHeadingRange &&
      match.ball.lastTouchTeamId !== winner.teamId &&
      PitchService.getDistance(winner.state.position, ownGoal) <= 25;

    if (this.resolvePendingPass(match, winner.player.id, !isClearance)) {
      return true;
    }

    if (insideHeadingRange) {
      this.ballInteraction.assignPossession(
        winner.player.id,
        winner.teamId,
        match.ball,
      );
      this.ballInteraction.updateControlledBall(winner.state, match.ball);
      this.executeShot(
        match,
        team,
        winner.player,
        winner.state,
        context,
        "HEADER",
        contactHeight,
      );
      return true;
    }

    if (isClearance) {
      MatchStatisticsService.recordClearance(
        match,
        winner.player.id,
        Math.abs(winner.state.position.x - ownGoal.x) <=
          PITCH_DIMENSIONS.length * 0.11 &&
          Math.abs(winner.state.position.y - ownGoal.y) <=
            PITCH_DIMENSIONS.width * 0.237,
      );
      this.pendingClearances.set(match.id, {
        playerId: winner.player.id,
        teamId: winner.teamId,
        tick: match.tick,
      });
    }
    this.redirectHeader(match, winner, context, contactHeight);
    return true;
  }

  private redirectHeader(
    match: MatchState,
    winner: {
      player: Player;
      state: PlayerMatchState;
      teamId: string;
    },
    context: DecisionContext,
    contactHeight: number,
  ): void {
    const forwardTeammate = context.teammates
      .filter((teammate) => teammate.player.position !== "GK")
      .map((teammate) => ({
        teammate,
        distance: PitchService.getDistance(
          winner.state.position,
          teammate.state.position,
        ),
        forwardDistance: this.positionService.getForwardDistance(
          winner.state.position,
          teammate.state.position,
          context.attackingDirection,
        ),
      }))
      .filter(({ distance, forwardDistance }) =>
        distance <= 22 && forwardDistance > 2,
      )
      .sort((a, b) => a.distance - b.distance)[0]?.teammate;

    const attackSign = this.positionService.getAttackSign(
      context.attackingDirection,
    );
    const target = forwardTeammate?.state.position ?? {
      x: winner.state.position.x + attackSign * 25,
      y: PITCH_DIMENSIONS.width / 2,
    };
    const headingAccuracy = Math.max(
      0,
      Math.min(1, winner.player.attributes.heading / 20),
    );
    const direction =
      Math.atan2(
        target.y - winner.state.position.y,
        target.x - winner.state.position.x,
      ) +
      (this.random() - 0.5) * (0.08 + (1 - headingAccuracy) * 0.65);

    this.ballInteraction.deflectBall(
      match.ball,
      direction,
      forwardTeammate
        ? 9 + winner.player.attributes.heading * 0.3
        : 13 + winner.player.attributes.strength * 0.2,
      forwardTeammate ? 1.2 : 4.5,
    );
    match.ball.height = Math.max(0.35, contactHeight * 0.65);
    this.setLastTouchTeamId(match, winner.teamId);
  }

  private keeperCollects(
    match: MatchState,
    team: Team,
    keeper: Player,
    state: PlayerMatchState,
    context: GoalkeeperContext,
    deltaTime: number,
    mustKick: boolean,
  ): boolean {
    const ball = match.ball;
    if (ball.possessionPlayerId !== null || ball.height > 2.5) return false;
    if (
      this.isLockedOut(match, keeper.id) ||
      this.isOwnPassInFlight(match, keeper.id)
    ) return false;

    const previous = {
      x: ball.position.x - ball.velocity.x * deltaTime,
      y: ball.position.y - ball.velocity.y * deltaTime,
    };
    if (
      PitchService.getDistanceFromSegment(
        state.position,
        previous,
        ball.position,
      ) > 1.8
    ) return false;

    const inBox =
      Math.abs(ball.position.x - context.goalPosition.x) <= 16.5 &&
      Math.abs(ball.position.y - context.goalPosition.y) <= 20.16;
    const speed = Math.hypot(ball.velocity.x, ball.velocity.y);
    const catchChance = Math.max(
      0.2,
      Math.min(
        0.97,
        0.55 + keeper.attributes.handling * 0.02 - speed * 0.01,
      ),
    );

    if (inBox && !mustKick && this.random() < catchChance) {
      this.ballInteraction.assignPossession(keeper.id, team.id, ball);
      this.ballInteraction.updateControlledBall(state, ball);
      this.grantPossessionShield(match, keeper.id);
      this.resolvePendingPass(match, keeper.id);
      return true;
    }

    this.resolvePendingPass(match, keeper.id, false);
    const forward =
      context.attackingDirection === "LEFT_TO_RIGHT" ? 0 : Math.PI;
    this.ballInteraction.deflectBall(
      ball,
      forward + (this.random() - 0.5) * 1.2,
      18,
      7,
    );
    this.setLastTouchTeamId(match, team.id);
    this.lockOut(match, keeper.id);
    return true;
  }

  private updateGoalkeeper(
    match: MatchState,
    team: Team,
    teamState: TeamMatchState,
    opponents: Team,
    opponentState: TeamMatchState,
    direction: PlayingDirection,
    deltaTime: number,
  ): void {
    const goalkeeper = team.players.find((player) => player.position === "GK");
    if (!goalkeeper) return;

    const state = teamState.playerStates[goalkeeper.id];
    if (!state || state.sentOff) return;

    const context = this.createGoalkeeperContext(
      match,
      goalkeeper,
      state,
      team,
      teamState,
      opponents,
      opponentState,
      direction,
    );
    const decision = this.goalkeeperDecision.decide(context);
    if (decision.action === "DIVE") {
      const shot = this.pendingShots.get(match.id);
      if (shot && shot.teamId !== team.id) {
        shot.keeperDived = true;

        if (shot.firstDiveGap === undefined && decision.targetPosition) {
          shot.firstDiveGap = PitchService.getDistance(
            state.position,
            decision.targetPosition,
          );
        }
      }
    }
    this.goalkeeperAction.execute(state, decision);
    if (decision.action === "DIVE" && decision.targetPosition) {
      this.goalkeeperAction.dive(
        state,
        decision.targetPosition,
        goalkeeper.attributes.reflexes,
        deltaTime,
      );
    }

    if (decision.action === "DISTRIBUTE") {
      this.distributeGoalkeeperBall(
        match,
        goalkeeper,
        state,
        team,
        teamState,
        context,
      );
      return;
    }

    if (
      ["RUSH_OUT", "CLEAR", "CLAIM_CROSS", "PUNCH"].includes(
        decision.action,
      )
    ) {
      this.keeperCollects(
        match,
        team,
        goalkeeper,
        state,
        context,
        deltaTime,
        decision.action === "CLEAR",
      );
      return;
    }

    if (!decision.saveType) return;

    const predictedShot = this.goalkeeperPrediction.predictShot(
      context,
      match.ball,
    );
    const effectiveShot =
      predictedShot && decision.targetPosition
        ? { ...predictedShot, crossingPosition: decision.targetPosition }
        : predictedShot;

    if (effectiveShot?.isOnTarget) {
      if (
        !this.rollShotSave(
          match,
          goalkeeper.id,
          state,
          context,
          effectiveShot,
          decision.saveType,
        )
      ) {
        return;
      }
    } else if (decision.saveType !== "PUNCH") {
      return;
    }

    const saved = this.goalkeeperSaveExecution.execute(
      context,
      state,
      match.ball,
      decision.saveType,
      true,
    );

    if (saved) {
      this.recordGoalkeeperSave(match, team.id, goalkeeper.id);
    }
  }

  private createGoalkeeperContext(
    match: MatchState,
    goalkeeper: Player,
    goalkeeperState: PlayerMatchState,
    team: Team,
    teamState: TeamMatchState,
    opponents: Team,
    opponentState: TeamMatchState,
    direction: PlayingDirection,
  ): GoalkeeperContext {
    const ownGoalX = direction === "LEFT_TO_RIGHT"
      ? 0
      : PITCH_DIMENSIONS.length;

    return {
      tick: match.tick,
      goalkeeper: {
        playerId: goalkeeper.id,
        teamId: team.id,
        position: goalkeeperState.position,
        velocity: goalkeeperState.velocity,
        direction: goalkeeperState.direction,
        attributes: goalkeeper.attributes,
        stamina: goalkeeperState.stamina,
      },
      ball: match.ball,
      goalPosition: {
        x: ownGoalX,
        y: PITCH_DIMENSIONS.width / 2,
      },
      attackingDirection: direction,
      opponents: this.getDecisionPlayers(opponents, opponentState)
        .map(({ player, state }) => ({
          playerId: player.id,
          position: state.position,
        })),
      teammates: this.getDecisionPlayers(team, teamState)
        .filter(({ player }) => player.id !== goalkeeper.id)
        .map(({ player, state }) => ({
          playerId: player.id,
          position: state.position,
        })),
    };
  }

  private distributeGoalkeeperBall(
    match: MatchState,
    goalkeeper: Player,
    state: PlayerMatchState,
    team: Team,
    teamState: TeamMatchState,
    context: GoalkeeperContext,
  ): void {
    const teammates = this.getDecisionPlayers(team, teamState)
      .filter(({ player }) => player.id !== goalkeeper.id);
    const opponents =
      team.id === match.homeTeam.id
        ? this.getDecisionPlayers(match.awayTeam, match.awayTeamState)
        : this.getDecisionPlayers(match.homeTeam, match.homeTeamState);
    const goalkeeperPasser = { player: goalkeeper, state };
    const perceivedOpponents = OffsideService.perceivedBy(
      goalkeeperPasser,
      opponents,
    );
    const eligibleTeammates = teammates.filter(
      ({ state }) =>
        !OffsideService.isOffsidePosition(
          state.position,
          match.ball.position,
          context.attackingDirection,
          perceivedOpponents,
          OffsideService.passerTolerance(goalkeeperPasser),
        ),
    );
    const target = this.goalkeeperDistribution.selectDistributionTarget(
      state.position,
      eligibleTeammates,
    );

    if (!target) {
      const direction = this.positionService.getAttackSign(
        context.attackingDirection,
      );
      const released = this.ballInteraction.releaseBall(
        goalkeeper.id,
        match.ball,
        {
          horizontalSpeed: 20,
          verticalSpeed: 12,
          // Spread the punt up to ~23 degrees either side.
          direction:
            (direction > 0 ? 0 : Math.PI) + (this.random() - 0.5) * 0.8,
        },
      );

      if (released) {
        this.setLastTouchTeamId(match, team.id);
        this.lockOut(match, goalkeeper.id);
        const counted = this.recordPassAttempt(
          match,
          team.id,
          goalkeeper.id,
          "LONG",
        );
        this.pendingPasses.set(match.id, {
          passerId: goalkeeper.id,
          receiverId: null,
          teamId: team.id,
          tick: match.tick,
          kind: "LONG",
          counted,
          miscontrolledPlayerIds: new Set(),
          offsideCandidates: this.getOffsideCandidates(
            match,
            team,
            teamState,
            goalkeeper.id,
          ),
        });
      }
      return;
    }

    const receiver = target.targetPlayerId
      ? teamState.playerStates[target.targetPlayerId]
      : undefined;
    const result = this.passing.executePass(
      goalkeeper,
      state,
      team.id,
      match.ball,
      {
        type: target.type === "LONG" ? "LONG" : "SHORT",
        targetPosition: target.targetPosition,
        ...(target.targetPlayerId && {
          targetPlayerId: target.targetPlayerId,
        }),
      },
      receiver,
    );

    if (result.successful) {
      this.setLastTouchTeamId(match, team.id);
      this.lockOut(match, goalkeeper.id);
      const keeperKind: PassKind = target.type === "LONG" ? "LONG" : "SHORT";

      const counted = this.recordPassAttempt(
        match,
        team.id,
        goalkeeper.id,
        keeperKind,
      );
      this.pendingPasses.set(match.id, {
        passerId: goalkeeper.id,
        receiverId: target.targetPlayerId ?? null,
        teamId: team.id,
        tick: match.tick,
        kind: keeperKind,
        counted,
        miscontrolledPlayerIds: new Set(),
        offsideCandidates: this.getOffsideCandidates(
          match,
          team,
          teamState,
          goalkeeper.id,
        ),
      });
    }
  }

  // Planning phase: decide for every outfield player of one team without
  // executing anything.
  private planOutfieldActions(
    match: MatchState,
    team: Team,
    teamState: TeamMatchState,
    opponents: Team,
    opponentState: TeamMatchState,
    direction: PlayingDirection,
  ): PlannedAction[] {
    const planned: PlannedAction[] = [];

    for (const player of team.players) {
      if (player.position === "GK") continue;
      const state = teamState.playerStates[player.id];
      if (!state) continue;

      this.actionEngine.update(state, match.tick);
      const context = this.createDecisionContext(
        match,
        player,
        state,
        team,
        teamState,
        opponents,
        opponentState,
        direction,
      );
      if (context.blockOpportunity) {
        this.decisionEngine.invalidateDecision(player.id);
      }
      const decision = this.decisionEngine.decide(context);
      planned.push({ team, teamState, player, state, context, decision });
    }

    return planned;
  }

  private createDecisionContext(
    match: MatchState,
    player: Player,
    state: PlayerMatchState,
    team: Team,
    teamState: TeamMatchState,
    opponents: Team,
    opponentState: TeamMatchState,
    direction: PlayingDirection,
  ): DecisionContext {
    const goalX = direction === "LEFT_TO_RIGHT"
      ? PITCH_DIMENSIONS.length
      : 0;
    const decisionPlayers = this.getDecisionPlayers(team, teamState);
    const rivals = this.getDecisionPlayers(opponents, opponentState);
    const blockOpportunity = this.blockOpportunities.get(player.id);

    const phase = match.ball.possessionTeamId === null
      ? "TRANSITION"
      : match.ball.possessionTeamId === team.id
        ? "ATTACKING"
        : "DEFENDING";

    // Rank among teammates by distance to the ball (0 = closest).
    const ballDistance = PitchService.getDistance(
      state.position,
      match.ball.position,
    );
    const ballRank = decisionPlayers.filter(
      (item) =>
        item.player.id !== player.id &&
        item.player.position !== "GK" &&
        PitchService.getDistance(item.state.position, match.ball.position) <
          ballDistance,
    ).length;

    const slot = this.getFormationSlot(team, player);
    const tactics = TacticsService.resolve(team.tactics);
    const pass = this.pendingPasses.get(match.id);
    const ourPass =
      pass?.teamId === team.id &&
      match.ball.lastTouchTeamId === team.id &&
      pass.miscontrolledPlayerIds.size === 0;
    const holdBack =
      match.ball.possessionTeamId === null &&
      !ourPass &&
      ["CB", "LB", "RB", "DM", "CM"].includes(player.position);
    const shapePhase = holdBack ? "DEFENDING" : phase;
    const formation = slot
      ? {
          ...FormationPositioningService.getShape(
            slot,
            shapePhase,
            match.ball.position,
            direction,
            team.tactics.formationFluidity,
            tactics
          ),
          ballRank,
        }
      : undefined;

    if (
      formation &&
      PlayerTraitService.hasTrait(player.traits, "WORKHORSE")
    ) {
      formation.roamRadius *= 1.2;
    }

    const ownGoalX = PITCH_DIMENSIONS.length - goalX;
    if (
      formation &&
      phase === "ATTACKING" &&
      PlayerTraitService.hasTrait(player.traits, "LIKES_TO_PLAY_DEEP")
    ) {
      const sign = this.positionService.getAttackSign(direction);
      const ballDepth = Math.abs(match.ball.position.x - ownGoalX);
      const shapeDepth = Math.abs(formation.shapePosition.x - ownGoalX);
      const deeper = Math.max(
        15,
        Math.min(
          shapeDepth - 5,
          ballDepth - 8,
          PITCH_DIMENSIONS.length * 0.55,
        ),
      );

      formation.shapePosition = {
        x: ownGoalX + sign * Math.min(shapeDepth, deeper),
        y: formation.shapePosition.y,
      };
    }

    // Back line and DM stay goal side of the ball when the opponent has it.
    if (
      formation &&
      shapePhase === "DEFENDING" &&
      ["CB", "LB", "RB", "DM", "CM"].includes(player.position)
    ) {
      const sign = this.positionService.getAttackSign(direction);
      const ballDepth = Math.abs(match.ball.position.x - ownGoalX);
      const cushion =
        player.position === "CM" ? 0 : player.position === "DM" ? 2 : 6;
      const trapper = PlayerTraitService.hasTrait(
        player.traits,
        "OFFSIDE_TRAPPER",
      );
      const maxDepth = Math.max(
        6,
        ballDepth - cushion - (trapper ? 1.5 : 0),
      );

      if (Math.abs(formation.shapePosition.x - ownGoalX) > maxDepth) {
        formation.shapePosition = {
          x: ownGoalX + sign * maxDepth,
          y: formation.shapePosition.y,
        };
      }
    }

    const teamKey = `${match.id}:${team.id}`;
    const self = { player, state };
    const carrier = decisionPlayers.find(
      (item) => item.player.id === match.ball.possessionPlayerId,
    );

    let tempoSpot: Vector2D | undefined;
    let ballCall = carrier
      ? this.dictateTempo.getCall(teamKey, match.tick, carrier.player.id)
      : undefined;

    if (
      carrier &&
      carrier.player.id !== player.id &&
      PlayerTraitService.hasTrait(player.traits, "DICTATES_TEMPO") &&
      DictateTempoService.canDictateFrom(carrier) &&
      PitchService.getDistance(state.position, carrier.state.position) < 30
    ) {
      const view = {
        carrier,
        teammates: decisionPlayers,
        opponents: rivals,
        direction,
        ...(formation &&
          PlayerTraitService.hasTrait(player.traits, "LIKES_TO_PLAY_DEEP") && {
            furthestX:
              formation.shapePosition.x +
              this.positionService.getAttackSign(direction) * 5,
          }),
      };

      if (ballCall?.callerId === player.id) {
        tempoSpot = { ...state.position };
      } else if (
        !ballCall &&
        this.dictateTempo.isReady(teamKey, player.id, match.tick)
      ) {
        tempoSpot = this.dictateTempo.findSpot(self, view);
        if (this.dictateTempo.tryCall(teamKey, match.tick, self, view)) {
          this.decisionEngine.invalidateDecision(carrier.player.id);
          ballCall = this.dictateTempo.getCall(
            teamKey,
            match.tick,
            carrier.player.id,
          );
        }
      }
    }

    const dictating =
      match.ball.possessionPlayerId === player.id &&
      this.dictateTempo.isDictating(teamKey, match.tick, player.id);

    const isTrapLineDefender = ["CB", "LB", "RB"].includes(player.position);
    const canInitiateTrap = team.tactics.offsideTrap === true
      ? isTrapLineDefender
      : team.tactics.offsideTrap === undefined &&
        PlayerTraitService.hasTrait(player.traits, "OFFSIDE_TRAPPER");

    if (phase === "DEFENDING" && canInitiateTrap) {
      this.offsideTrap.tryTrigger(teamKey, match.tick, {
        trapper: self,
        teammates: decisionPlayers,
        attackers: rivals,
        ball: match.ball.position,
        ownGoalX,
        forceLineFollow: team.tactics.offsideTrap === true,
      });
    }
    const stepUpTarget = this.offsideTrap.getStepTarget(
      teamKey,
      match.tick,
      self,
      ownGoalX,
      match.ball.position,
    );

    return {
      tick: match.tick,
      phase,
      attackingDirection: direction,
      tactics,
      holdBack,
      ball: {
        position: { ...match.ball.position },
        possessionTeamId: match.ball.possessionTeamId,
        possessionPlayerId: match.ball.possessionPlayerId,
      },
      player: { player, state },
      teammates: decisionPlayers.filter(
        (item) => item.player.id !== player.id,
      ),
      opponents: rivals,
      goalPosition: {
        x: goalX,
        y: PITCH_DIMENSIONS.width / 2,
      },
      ...(formation && { formation }),
      ...(match.ball.possessionPlayerId === player.id && {
        carry: {
          distance: this.possessionOrigins.has(player.id)
            ? PitchService.getDistance(
                this.possessionOrigins.get(player.id)!,
                state.position,
              )
            : 0,
        },
      }),
      ...(blockOpportunity && { blockOpportunity }),
      ...(tempoSpot && { tempoSpot }),
      ...(ballCall && { ballCall }),
      ...(dictating && { dictating }),
      ...(stepUpTarget && { stepUpTarget }),
    };
  }

  // Finds the formation slot for a player. When several players share a
  // position name (e.g. two CBs) they are matched to slots in order.
  private getFormationSlot(
    team: Team,
    player: Player,
  ): FormationSlot | undefined {
    const slots = team.formation.slots.filter(
      (slot) => slot.position === player.position,
    );
    const samePosition = team.players.filter(
      (candidate) => candidate.position === player.position,
    );

    return slots[samePosition.indexOf(player)] ?? slots[0];
  }


  private constrainToFormation(
    decision: DecisionResult,
    context: DecisionContext,
  ): DecisionResult {
    const formation = context.formation;
    const target = decision.targetPosition;

    if (!target) return decision;

    let constrainedTarget = target;
    if (formation) {
      const isChaser = TacticsService.isChaser(
        formation.ballRank,
        context.tactics,
      );

      if (!(isChaser && context.phase === "TRANSITION")) {
        const roam = formation.roamRadius * (isChaser ? 1.6 : 1);
        const distance = PitchService.getDistance(
          constrainedTarget,
          formation.shapePosition,
        );

        if (distance > roam) {
          const ratio = roam / distance;
          constrainedTarget = {
            x:
              formation.shapePosition.x +
              (constrainedTarget.x - formation.shapePosition.x) * ratio,
            y:
              formation.shapePosition.y +
              (constrainedTarget.y - formation.shapePosition.y) * ratio,
          };
        }
      }
    }

    if (
      context.phase === "ATTACKING" &&
      ["MOVE", "SUPPORT", "MAKE_RUN"].includes(decision.action)
    ) {
      constrainedTarget = OffsideService.clampTargetOnside(
        constrainedTarget,
        context.ball.position,
        context.attackingDirection,
        OffsideService.perceivedBy(context.player, context.opponents),
        OffsideService.runMargin(context.player, context.tick),
      );
    }

    return { ...decision, targetPosition: constrainedTarget };
  }

  private executeDecision(
    match: MatchState,
    team: Team,
    teamState: TeamMatchState,
    player: Player,
    state: PlayerMatchState,
    context: DecisionContext,
    decision: DecisionResult,
  ): void {
    const runs = this.cornerRuns.get(match.id);
    if (runs) {
      if (match.ball.possessionPlayerId !== null || match.tick >= runs.until) {
        this.cornerRuns.delete(match.id);
      } else {
        const target = runs.targets.get(player.id);
        if (target) {
          this.cancelRunningAction(player.id, state);
          state.targetPosition = target;
          state.isMoving = true;
          state.currentAction = "RUNNING";
          return;
        }
      }
    }

    if (match.ball.possessionPlayerId === player.id) {
      const call = this.dictateTempo.getCall(
        `${match.id}:${team.id}`,
        match.tick,
        player.id,
      );
      if (call && context.ballCall?.callerId !== call.callerId) {
        context = { ...context, ballCall: call };
        this.decisionEngine.invalidateDecision(player.id);
        decision = this.decisionEngine.decide(context);
      }
    }

    this.waitingToRelease.delete(player.id);

    if (
      ON_BALL_ACTIONS.includes(decision.action) &&
      match.ball.possessionPlayerId !== player.id
    ) {
      return;
    }

    switch (decision.action) {
      case "PRESS":
        this.actionEngine.execute(state, decision, match.tick);
        return;
      
      case "BLOCK_SHOT":
      case "COVER_GOAL":
      case "GET_OPEN":
      case "STEP_UP":
        // No formation clamp: so they can leave their zone.
        this.actionEngine.execute(state, decision, match.tick);
        return;

      case "MOVE":
      case "SUPPORT":
      case "MAKE_RUN":
      case "MARK":
      case "TRACK_BACK":
        this.actionEngine.execute(
          state,
          this.constrainToFormation(decision, context),
          match.tick,
        );
        return;

      case "INTERCEPT": {
        // A possessed ball cannot be intercepted; just keep moving to it.
        if (match.ball.possessionPlayerId !== null) {
          this.actionEngine.execute(state, decision, match.tick);
          return;
        }

        // A live shot is blocked or saved, not intercepted.
        if (this.isShotLive(match)) return;

        // Don't let the player who just released the ball "intercept" it.
        if (
          this.isLockedOut(match, player.id) ||
          this.isOwnPassInFlight(match, player.id)
        ) return;

        // A defender next to the passer cannot snatch a pass that has only
        // just been played.
        if (this.isPassProtected(match, team.id)) return;

        this.cancelRunningAction(player.id, state);
        const inRange =
          PitchService.getDistance(state.position, match.ball.position) <=
          INTERCEPTION_CONSTANTS.INTERCEPTION_RADIUS;

        this.interception.resolveInterception(
          [{ player, state }],
          team.id,
          match.ball,
          !inRange || this.mayContestPass(match, player.id, team.id)
            ? this.contestScale(match, team.id)
            : 0,
        );

        return;
      }

      case "PASS":
      case "THROUGH_BALL":
      case "LONG_BALL": {
        const toCaller =
          context.ballCall !== undefined &&
          decision.targetPlayerId === context.ballCall.callerId;
        const creating = CreatorTraitService.getBonus(context, decision) > 0;
        const deepLong = DeepLongBallService.getBonus(context, decision) > 0;
        const maxHold = toCaller || context.dictating || creating || deepLong
          ? DictateTempoService.CALL_HOLD_TICKS
          : undefined;

        if (this.mustKeepBall(match, player.id, context, maxHold)) {
          const started = this.possessionStarts.get(player.id)!;
          const hold = Math.min(
            this.getHoldTicks(context),
            maxHold ?? Infinity,
          );
          const otherId =
            team.id === match.homeTeam.id
              ? match.awayTeam.id
              : match.homeTeam.id;
          this.offsideTrap.notePassIntent(
            `${match.id}:${otherId}`,
            match.tick,
            started + hold,
          );
          this.carryAndReassess(player, state, context);
          return;
        }

        const receiver = context.teammates.find(
          (teammate) => teammate.player.id === decision.targetPlayerId,
        );
        if (
          receiver &&
          OffsideService.isOffsidePosition(
            receiver.state.position,
            context.ball.position,
            context.attackingDirection,
            OffsideService.perceivedBy(context.player, context.opponents),
            OffsideService.passerTolerance(context.player),
          )
        ) {
          this.carryAndReassess(player, state, context);
          return;
        }

        this.executePass(match, team, teamState, player, state, context, decision);
        return;
      }

      case "CROSS":
        {
          const creating = CreatorTraitService.getBonus(context, decision) > 0;
          const maxHold = context.dictating || creating
            ? DictateTempoService.CALL_HOLD_TICKS
            : undefined;
          if (this.mustKeepBall(match, player.id, context, maxHold)) {
            this.carryAndReassess(player, state, context);
            return;
          }
        }
        this.executeCross(match, team, player, state, context, decision);
        return;

      case "SHOOT":
        if (this.mustKeepBall(match, player.id, context,MatchActionService.SHOT_MIN_HOLD_TICKS)) {
          this.carryAndReassess(player, state, context);
          return;
        }
        this.executeShot(match, team, player, state, context);
        return;

      case "CLEAR":
        if (
          this.mustKeepBall(
            match,
            player.id,
            context,
            MatchActionService.CLEAR_MIN_HOLD_TICKS,
          )
        ) {
          this.carryAndReassess(player, state, context);
          return;
        }
        this.executeClearance(match, team, player, state, context);
        return;

      case "DRIBBLE":
        this.cancelRunningAction(player.id, state);
        state.targetPosition = decision.targetPosition
          ? PitchService.clampPosition(decision.targetPosition)
          : PitchService.clampPosition({
              x: state.position.x + this.positionService.getAttackSign(
                context.attackingDirection,
              ) * 8,
              y: state.position.y,
            });
        state.isMoving = true;
        state.currentAction = "DRIBBLING";
        return;

      case "HOLD_BALL":
        this.cancelRunningAction(player.id, state);
        state.targetPosition = null;
        state.isMoving = false;
        state.currentAction = "IDLE";
        return;

      case "TACKLE":
      case "HARD_TACKLE":
        this.executeTackle(match, team.id, player, state, context, decision);
        return;
    }
  }

  private executePass(
    match: MatchState,
    team: Team,
    teamState: TeamMatchState,
    player: Player,
    state: PlayerMatchState,
    context: DecisionContext,
    decision: DecisionResult,
  ): void {
    if (!decision.targetPosition) return;
    this.cancelRunningAction(player.id, state);

    const passType = decision.action === "THROUGH_BALL"
      ? "THROUGH"
      : decision.action === "LONG_BALL"
        ? "LONG"
        : "SHORT";
    const receiver = decision.targetPlayerId
      ? teamState.playerStates[decision.targetPlayerId]
      : undefined;
    const result = this.passing.executePass(
      player,
      state,
      team.id,
      match.ball,
      {
        type: passType,
        targetPosition: decision.targetPosition,
        pressure: calculatePressure(state.position, context.opponents),
        ...(decision.targetPlayerId && {
          targetPlayerId: decision.targetPlayerId,
        }),
      },
      receiver,
    );
    if (!result.successful) {
      //debugLog(
       // `[pass] release_failed match=${match.id} tick=${match.tick} passer=${player.name} kind=${passType} reason=${result.message ?? "unknown"}`,
      //);
      return;
    }

    const target = context.teammates.find(
      (teammate) => teammate.player.id === decision.targetPlayerId,
    );
    const sign = context.attackingDirection === "LEFT_TO_RIGHT" ? 1 : -1;
    if (
      context.dictating &&
      target &&
      ["ST", "LW", "RW", "LAM", "RAM", "AM"].includes(
        target.player.position,
      ) &&
      (target.state.position.x - state.position.x) * sign > 5
    ) {
      this.dictateTempo.stats.forwardPasses++;
    }

    this.setLastTouchTeamId(match, team.id);
    this.lockOut(match, player.id);
    state.currentAction = "PASSING";

    const counted = this.recordPassAttempt(
      match,
      team.id,
      player.id,
      passType,
    );
    const predicted = decision.targetPlayerId
      ? PassPredictionStore.take(player.id, decision.targetPlayerId, passType)
      : undefined;

    this.pendingPasses.set(match.id, {
      passerId: player.id,
      receiverId: decision.targetPlayerId ?? null,
      teamId: team.id,
      tick: match.tick,
      kind: passType,
      counted,
      miscontrolledPlayerIds: new Set(),
      predicted,
      offsideCandidates: this.getOffsideCandidates(
        match,
        team,
        teamState,
        player.id,
      ),
    });
  }

  private executeClearance(
    match: MatchState,
    team: Team,
    player: Player,
    state: PlayerMatchState,
    context: DecisionContext,
  ): void {
    this.cancelRunningAction(player.id, state);
    const attributes = player.attributes;
    const skill = Math.min(
      1,
      (attributes.composure * 0.5 +
        attributes.strength * 0.2 +
        attributes.decisions * 0.3) /
        20,
    );
    const sign = this.positionService.getAttackSign(
      context.attackingDirection,
    );
    const base = ClearanceService.chooseClearance(
      state.position,
      sign,
      context.opponents,
      `${player.id}:${match.tick}`,
    );
    const baseDirection = sign > 0 ? base : Math.PI - base;
    const pressure = calculatePressure(state.position, context.opponents);
    const error =
      (this.random() - 0.5) *
      (0.1 + (1 - skill) * 0.5 + pressure * 0.3);

    const released = this.ballInteraction.releaseBall(player.id, match.ball, {
      horizontalSpeed:
        16 + attributes.strength * 0.4 + this.random() * 4,
      verticalSpeed: 7 + this.random() * 4,
      direction: baseDirection + error,
    });
    if (!released) return;

    match.ball.lastTouchTeamId = team.id;
    this.lockOut(match, player.id);
    state.currentAction = "PASSING";
    const ownGoal = {
      x: PITCH_DIMENSIONS.length - context.goalPosition.x,
      y: PITCH_DIMENSIONS.width / 2,
    };
    const ownBoxDepth = PITCH_DIMENSIONS.length * 0.11;
    const ownBoxHalfWidth = PITCH_DIMENSIONS.width * 0.237;
    MatchStatisticsService.recordClearance(
      match,
      player.id,
      Math.abs(state.position.x - ownGoal.x) <= ownBoxDepth &&
        Math.abs(state.position.y - ownGoal.y) <= ownBoxHalfWidth,
    );
    this.pendingClearances.set(match.id, {
      playerId: player.id,
      teamId: team.id,
      tick: match.tick,
    });
    // debugLog(
    //   `[clearance] match=${match.id} tick=${match.tick} player=${player.id} zone=${(PitchService.getDistance(state.position, ownGoal) / PITCH_DIMENSIONS.length).toFixed(3)} pressure=${pressure.toFixed(3)}`,
    // );
  }

  private executeCross(
    match: MatchState,
    team: Team,
    player: Player,
    state: PlayerMatchState,
    context: DecisionContext,
    decision: DecisionResult,
  ): void {
    const targetPosition = decision.targetPosition;
    if (!targetPosition) return;

    this.cancelRunningAction(player.id, state);
    const nearestOpponent = context.opponents.reduce(
      (nearest, opponent) =>
        Math.min(
          nearest,
          PitchService.getDistance(state.position, opponent.state.position),
        ),
      Infinity,
    );
    const result = this.crossing.execute(
      player,
      team.id,
      match.ball,
      {
        type: CrossingService.typeFor(
          state.position,
          context.goalPosition,
          targetPosition,
        ),
        targetPosition,
        pressure: CrossingService.pressureFrom(nearestOpponent),
      },
    );
    if (!result.successful) {
      return;
    }

    this.lockOut(match, player.id);
    state.currentAction = "PASSING";

    const receiver = context.teammates
      .filter((teammate) => teammate.player.position !== "GK")
      .map((teammate) => ({
        teammate,
        distance: PitchService.getDistance(
          teammate.state.position,
          result.actualTargetPosition,
        ),
      }))
      .filter(({ distance }) => distance <= 8)
      .sort((a, b) => a.distance - b.distance)[0]?.teammate;

    const counted = this.recordPassAttempt(
      match,
      team.id,
      player.id,
      "CROSS",
    );
    this.pendingPasses.set(match.id, {
      passerId: player.id,
      receiverId: receiver?.player.id ?? null,
      teamId: team.id,
      tick: match.tick,
      kind: "CROSS",
      counted,
      miscontrolledPlayerIds: new Set(),
      offsideCandidates: this.getOffsideCandidates(
        match,
        team,
        this.getTeamState(match, team.id),
        player.id,
      ),
    });
  }

  private executeShot(
    match: MatchState,
    team: Team,
    player: Player,
    state: PlayerMatchState,
    context: DecisionContext,
    technique: ShotTechnique = "FOOT",
    contactHeight?: number,
    executionSkill?: number,
    targetPosition: Vector2D = context.goalPosition,
    shotType: ShotType = "POWER",
    isPenalty = false,
  ): boolean {
    this.cancelRunningAction(player.id, state);
    const result = this.shooting.executeShot(
      player,
      state,
      match.ball,
      {
        type: shotType,
        targetPosition,
        goalPosition: context.goalPosition,
        technique,
        ...(contactHeight !== undefined && { contactHeight }),
        ...(executionSkill !== undefined && { executionSkill }),
      },
      context.opponents.map((opponent) => opponent.state),
      this.getTeamState(match, team.id).teamMomentum,
    );
    if (result.successful) {
      this.drainStamina(state, STAMINA_CONSTANTS.SHOT_COST);
      this.setLastTouchTeamId(match, team.id);
      this.lockOut(match, player.id);
      state.currentAction = "SHOOTING";
      for (const [clearancePlayerId, failed] of this.failedClearances) {
        if (
          match.tick - failed.tick <=
            MatchActionService.CLEARANCE_SHOT_WINDOW_TICKS &&
          failed.teamId !== team.id
        ) {
          MatchStatisticsService.recordClearanceShotConceded(
            match,
            clearancePlayerId,
          );
          this.failedClearances.delete(clearancePlayerId);
        } else if (
          match.tick - failed.tick >
          MatchActionService.CLEARANCE_SHOT_WINDOW_TICKS
        ) {
          this.failedClearances.delete(clearancePlayerId);
        }
      }

      const defenders = context.opponents.filter(
        (opponent) => opponent.player.position !== "GK",
      );
      const nearestDefender = defenders.reduce(
        (nearest, defender) =>
          Math.min(
            nearest,
            PitchService.getDistance(state.position, defender.state.position),
          ),
        Infinity,
      );
      const blockers = defenders.filter(
        (defender) =>
          PitchService.getDistance(
            defender.state.position,
            context.goalPosition,
          ) >= 4 &&
          PitchService.getDistanceFromSegment(
            defender.state.position,
            state.position,
            context.goalPosition,
          ) < 1.5,
      ).length;
      const xg = ExpectedGoalsService.calculate({
        from: state.position,
        goal: context.goalPosition,
        technique,
        isPenalty,
        isFreeKick:
          match.restart?.type === "FREE_KICK" &&
          match.restart.teamId === team.id,
        nearestDefender,
        blockers,
      });

      // Make the shot imperfect BEFORE it is recorded, so "on target" below
      // reflects where the ball is really going.
      this.applyShotInaccuracy(
        player,
        state,
        context,
        match.ball,
        technique,
        executionSkill,
        isPenalty,
      );

      const defendingTeam =
        team.id === match.homeTeam.id ? match.awayTeam : match.homeTeam;
      const defendingTeamState =
        team.id === match.homeTeam.id
          ? match.awayTeamState
          : match.homeTeamState;
      const defendingDirection =
        team.id === match.homeTeam.id
          ? match.awayDirection
          : match.homeDirection;
      const goalkeeper = defendingTeam.players.find(
        (candidate) => candidate.position === "GK",
      );
      const goalkeeperStateBeforeDismissal = goalkeeper
        ? defendingTeamState.playerStates[goalkeeper.id]
        : undefined;
      const goalkeeperState = goalkeeperStateBeforeDismissal?.sentOff
        ? undefined
        : goalkeeperStateBeforeDismissal;

      const predictedShot =
        goalkeeper && goalkeeperState
          ? this.goalkeeperPrediction.predictShot(
              this.createGoalkeeperContext(
                match,
                goalkeeper,
                goalkeeperState,
                defendingTeam,
                defendingTeamState,
                team,
                match.homeTeam.id === team.id
                  ? match.homeTeamState
                  : match.awayTeamState,
                defendingDirection,
              ),
              match.ball,
            )
          : undefined;
      const shotOnTarget = predictedShot?.isOnTarget ?? false;
      const xgot = predictedShot?.isOnTarget
        ? PostShotXgService.calculate(
            xg,
            predictedShot.crossingPosition.y,
            predictedShot.crossingHeight,
            Math.hypot(match.ball.velocity.x, match.ball.velocity.y),
          )
        : undefined;

      MatchStatisticsService.recordShot(
        match,
        team.id,
        player.id,
        shotOnTarget,
        xg,
        isPenalty,
      );

      MatchStatisticsService.recordShotByDistance(
        match,
        team.id,
        PitchService.getDistance(state.position, context.goalPosition),
        shotOnTarget,
      );

      const lastPass = this.lastCompletedPasses.get(match.id);
      const chanceCreatorId =
        lastPass !== undefined &&
        lastPass.teamId === team.id &&
        lastPass.receiverId === player.id &&
        lastPass.passerId !== player.id &&
        match.tick - lastPass.tick <= MatchActionService.ASSIST_WINDOW_TICKS
          ? lastPass.passerId
          : null;
      const assistPlayerId = chanceCreatorId;

      if (shotOnTarget && chanceCreatorId) {
        MatchStatisticsService.recordChanceCreated(
          match,
          team.id,
          chanceCreatorId,
        );
      }

      this.pendingShots.set(match.id, {
        shooterId: player.id,
        teamId: team.id,
        assistPlayerId,
        tick: match.tick,
        onTarget: shotOnTarget,
        xg,
        ...(xgot !== undefined && { xgot }),
        shotDistance: PitchService.getDistance(state.position, context.goalPosition),
        ...(goalkeeperState && {
          keeperOut: Math.abs(goalkeeperState.position.x - context.goalPosition.x),
        }),
        ...(isPenalty && { isPenalty: true }),
      });
            if (!isPenalty) this.assessShotBlocks(match);

      // const shotDist = PitchService.getDistance(state.position, context.goalPosition);
      // const goalSide = defenders.filter(
      //   (d) =>
      //     Math.abs(d.state.position.x - context.goalPosition.x) <
      //     Math.abs(state.position.x - context.goalPosition.x),
      // ).length;
      const goalX = context.goalPosition.x;
      const depths = defenders
        .map((d) => `${d.player.position}:${Math.abs(d.state.position.x - goalX).toFixed(0)}/${d.state.targetPosition ? Math.abs(d.state.targetPosition.x - goalX).toFixed(0) : "-"}`)
        .join(" ");
      // debugLog(`[shot] ${team.name} half=${context.attackingDirection} dist=${Math.abs(state.position.x - goalX).toFixed(0)} | ${depths}`);
    }

    return result.successful;
  }

  // Rotates the ball's direction by a random aiming error.
  private applyShotInaccuracy(
    player: Player,
    state: PlayerMatchState,
    context: DecisionContext,
    ball: MatchState["ball"],
    technique: ShotTechnique,
    executionSkillOverride?: number,
    isPenalty = false,
  ): void {
    const distance = PitchService.getDistance(
      state.position,
      context.goalPosition,
    );

    const skill = Math.max(
      0,
      Math.min(
        1,
        ((executionSkillOverride ??
          (technique === "HEADER"
            ? player.attributes.heading
            : player.attributes.shooting)) *
          0.6 +
          player.attributes.composure * 0.4) /
          20,
      ),
    );

    // Defenders close to the shooter (the goalkeeper is ignored).
    let nearest = Infinity;
    for (const opponent of context.opponents) {
      if (
        PitchService.getDistance(opponent.state.position, context.goalPosition) <
        4
      ) {
        continue;
      }

      nearest = Math.min(
        nearest,
        PitchService.getDistance(state.position, opponent.state.position),
      );
    }

    const pressure = nearest < 1.5 ? 1 : nearest < 3 ? 0.5 : 0;

    const sigma = isPenalty
      ? 0.04 + 0.08 * (1 - skill)
      : MatchActionService.SHOT_ERROR_BASE +
        MatchActionService.SHOT_ERROR_PER_METRE * distance +
        MatchActionService.SHOT_ERROR_UNSKILLED * (1 - skill) +
        MatchActionService.SHOT_ERROR_PRESSURE * pressure;

    // Standard normal random number (Box-Muller).
    const u1 = Math.max(1e-9, this.random());
    const u2 = this.random();
    const gaussian = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);

    const limit = MatchActionService.SHOT_ERROR_LIMIT;
    const error = Math.max(-limit, Math.min(limit, gaussian * sigma));

    const cos = Math.cos(error);
    const sin = Math.sin(error);

    ball.velocity = {
      x: ball.velocity.x * cos - ball.velocity.y * sin,
      y: ball.velocity.x * sin + ball.velocity.y * cos,
    };
  }

  private executeTackle(
    match: MatchState,
    teamId: string,
    player: Player,
    state: PlayerMatchState,
    context: DecisionContext,
    decision: DecisionResult,
  ): void {
    const carrierId = decision.targetPlayerId ?? context.ball.possessionPlayerId;
    const carrier = context.opponents.find(
      (opponent) => opponent.player.id === carrierId,
    );
    if (!carrier) return;

    if (match.ball.possessionPlayerId !== carrier.player.id) return;

    const distance = PitchService.getDistance(state.position, carrier.state.position);
    if (distance > 3) {
      state.targetPosition = { ...carrier.state.position };
      state.isMoving = true;
      state.currentAction = "PRESSING";
      return;
    }
    this.cancelRunningAction(player.id, state); // only once we're really tackling

    const onCooldown = (this.tackleCooldowns.get(player.id) ?? 0) > match.tick;
    if (onCooldown || this.isShielded(match, carrier.player.id)) {
      state.targetPosition = { ...carrier.state.position };
      state.isMoving = true;
      state.currentAction = "PRESSING";
      return;
    }

    const duelInput = {
      tackler: player,
      tacklerState: state,
      carrier: carrier.player,
      carrierState: carrier.state,
      hardTackle: decision.action === "HARD_TACKLE",
    };
    const ownGoal = {
      x: context.goalPosition.x === 0 ? PITCH_DIMENSIONS.length : 0,
      y: PITCH_DIMENSIONS.width / 2,
    };
    const nearOwnGoal =
      PitchService.getDistance(carrier.state.position, ownGoal) <
      DUEL_CONSTANTS.DANGER_DISTANCE;

    const commitEstimate = this.tackleDuel.estimate({
      ...duelInput,
      hardTackle: false,
    });
    if (
      commitEstimate.tackleChance <
      this.tackleDuel.getCommitThreshold(player, nearOwnGoal)
    ) {
      state.targetPosition = { ...carrier.state.position };
      state.isMoving = true;
      state.currentAction = "PRESSING";
      return;
    }

    this.tackleCooldowns.set(
      player.id,
      match.tick +
        WorkRateService.scaleTicks(
          MatchActionService.TACKLE_COOLDOWN_TICKS,
          player.attributes.workRate,
        ),
    );

    state.currentAction = "TACKLING";

    const outcome = this.tackleDuel.resolve(duelInput);
    const hardTackle = duelInput.hardTackle;
    const mayFoul = outcome.result !== "WON" || this.random() < 0.15;
    if (mayFoul && this.resolveFoul(match, teamId, player, state, carrier, hardTackle)) {
      return; // a foul is a foul, not a failed tackle attempt so we won't record
    }

    this.applyDuelOutcome(match, teamId, player, state, carrier, outcome);

    //debugLog(
     // `[duel] match=${match.id} tick=${match.tick} tackler=${player.name} carrier=${carrier.player.name} mode=${outcome.mode} chance=${outcome.tackleChance.toFixed(2)} clean=${outcome.cleanShare.toFixed(2)} front=${outcome.frontness.toFixed(2)} result=${outcome.result}`,
    //);

    MatchStatisticsService.recordTackle(
      match,
      teamId,
      player.id,
      outcome.result === "WON",
    );
    MatchStatisticsService.recordDuel(match, {
      tacklerTeamId: teamId,
      tacklerId: player.id,
      carrierTeamId: this.getPlayerTeamId(match, carrier.player.id),
      carrierId: carrier.player.id,
      kind: outcome.mode,
      result: outcome.result,
    });
    if (outcome.mode === "TAKE_ON") {
      this.resolveTakeOnDuel(
        match,
        carrier.player.id,
        player.id,
        outcome.result,
      );
    }
  }

  private resolveFoul(
    match: MatchState,
    offendingTeamId: string,
    fouler: Player,
    foulerState: PlayerMatchState,
    fouled: DecisionPlayer,
    hardTackle: boolean,
  ): boolean {
    if (!this.referee.callsFoul(match.referee, hardTackle)) return false;

    const fouledTeamId = this.getPlayerTeamId(match, fouled.player.id);
    const fouledIsHome = fouledTeamId === match.homeTeam.id;
    const fouledTeamDirection = fouledIsHome
      ? match.homeDirection
      : match.awayDirection;
    const restart = FoulRestartService.create(
      fouled.state.position,
      fouledTeamDirection,
    );
    const cardDecision = this.referee.issueCard(
      match.referee,
      hardTackle,
      foulerState.yellowCards ?? 0,
    );
    const card = cardDecision === "SECOND_YELLOW" ? "RED" : cardDecision;

    MatchStatisticsService.recordFoul(
      match,
      offendingTeamId,
      fouler.id,
      fouledTeamId,
      fouled.player.id,
    );

    if (card) {
      if (cardDecision === "SECOND_YELLOW") {
        MatchStatisticsService.recordCard(
          match,
          offendingTeamId,
          fouler.id,
          "YELLOW",
        );
        foulerState.yellowCards = (foulerState.yellowCards ?? 0) + 1;
        match.events.push({
          type: "CARD",
          tick: match.tick,
          minute: match.clock.minute,
          second: match.clock.second,
          teamId: offendingTeamId,
          playerId: fouler.id,
          card: "YELLOW",
        });
      }
      MatchStatisticsService.recordCard(match, offendingTeamId, fouler.id, card);
      if (card === "YELLOW") {
        foulerState.yellowCards = (foulerState.yellowCards ?? 0) + 1;
      } else {
        MatchRatingService.freezePlayer(match, fouler.id);
        foulerState.sentOff = true;
        foulerState.isMoving = false;
        foulerState.targetPosition = null;
        foulerState.velocity = { x: 0, y: 0 };
        foulerState.currentAction = "IDLE";
      }

      match.events.push({
        type: "CARD",
        tick: match.tick,
        minute: match.clock.minute,
        second: match.clock.second,
        teamId: offendingTeamId,
        playerId: fouler.id,
        card,
      });
    }

    match.events.push({
      type: "FOUL",
      tick: match.tick,
      minute: match.clock.minute,
      second: match.clock.second,
      offendingTeamId,
      fouledTeamId,
      foulerId: fouler.id,
      fouledPlayerId: fouled.player.id,
      position: { ...fouled.state.position },
      restartType: restart.type,
      card,
    });

    if (restart.type === "PENALTY") {
      MatchStatisticsService.recordPenaltyAward(
        match,
        fouledTeamId,
        fouled.player.id,
        offendingTeamId,
        fouler.id,
      );
      match.events.push({
        type: "PENALTY",
        tick: match.tick,
        minute: match.clock.minute,
        second: match.clock.second,
        teamId: fouledTeamId,
        offendingTeamId,
        foulerId: fouler.id,
        fouledPlayerId: fouled.player.id,
        takerId: null,
        outcome: "AWARDED",
      });
    }

    const activeShot = this.pendingShots.get(match.id);
    if (activeShot?.isPenalty && match.ball.possessionPlayerId) {
      this.resolvePenaltyOnPossession(
        match,
        activeShot,
        match.ball.possessionPlayerId,
      );
    }

    this.pendingPasses.delete(match.id);
    this.pendingShots.delete(match.id);
    this.clearPassContestTicks(match.id);
    this.lastCompletedPasses.delete(match.id);
    match.ball.position = { ...restart.position };
    match.ball.velocity = { x: 0, y: 0 };
    match.ball.height = 0;
    match.ball.verticalVelocity = 0;
    match.ball.spin = 0;
    match.ball.possessionPlayerId = null;
    match.ball.possessionTeamId = null;
    this.setLastTouchTeamId(match, fouledTeamId);
    match.restart = {
      type: restart.type,
      teamId: fouledTeamId,
      position: restart.position,
    };

    return true;
  }

  private applyDuelOutcome(
    match: MatchState,
    teamId: string,
    player: Player,
    state: PlayerMatchState,
    carrier: DecisionPlayer,
    outcome: DuelOutcome,
  ): void {
    const D = DUEL_CONSTANTS;

    switch (outcome.result) {
      case "WON":
        this.ballInteraction.assignPossession(player.id, teamId, match.ball);
        this.ballInteraction.updateControlledBall(state, match.ball);
        this.grantPossessionShield(match, player.id);
        this.drainStamina(carrier.state, D.STAMINA_COST_DISPOSSESSED);
        return;

      case "LOOSE": {
        const away = Math.atan2(
          carrier.state.position.y - state.position.y,
          carrier.state.position.x - state.position.x,
        );
        const direction = away + (this.random() - 0.5) * D.LOOSE_BALL_SPREAD;
        const speed =
          D.LOOSE_BALL_MIN_SPEED +
          this.random() * (D.LOOSE_BALL_MAX_SPEED - D.LOOSE_BALL_MIN_SPEED);

        this.ballInteraction.deflectBall(match.ball, direction, speed);
        this.setLastTouchTeamId(match, teamId);
        this.lockOut(match, carrier.player.id);
        this.drainStamina(carrier.state, D.STAMINA_COST_DISPOSSESSED);
        return;
      }

      case "BEATEN":
        state.currentSpeed *= D.BEATEN_SPEED_RETENTION;
        state.velocity = {
          x: state.velocity.x * D.BEATEN_SPEED_RETENTION,
          y: state.velocity.y * D.BEATEN_SPEED_RETENTION,
        };
        this.tackleCooldowns.set(
          player.id,
          match.tick +
            WorkRateService.scaleTicks(
              MatchActionService.TACKLE_COOLDOWN_TICKS +
                D.BEATEN_EXTRA_COOLDOWN_TICKS,
              player.attributes.workRate,
            ),
        );
        this.possessionShields.set(
          carrier.player.id,
          Math.max(
            this.possessionShields.get(carrier.player.id) ?? 0,
            match.tick + D.BEATEN_ESCAPE_SHIELD_TICKS,
          ),
        );
        this.drainStamina(carrier.state, D.STAMINA_COST_DRIBBLER_WIN);
        this.drainStamina(state, D.STAMINA_COST_TACKLER);
        return;
    }
  }

  private drainStamina(state: PlayerMatchState, amount: number): void {
    state.stamina = Math.max(0, state.stamina - amount);
  }

  private cancelRunningAction(
    playerId: string,
    state: PlayerMatchState,
  ): void {
    const execution = this.actionEngine.getExecution(playerId);
    if (execution?.status === "RUNNING") {
      this.actionEngine.cancel(execution, state);
    }
  }

  private recordPassAttempt(
    match: MatchState,
    teamId: string,
    passerId: string,
    kind: PassKind,
  ): boolean {
    const counted =
      this.stableUnit(`${match.id}:${match.tick}:${passerId}`) <
      MatchActionService.PASS_RECORD_RATE;
    if (counted) {
      MatchStatisticsService.recordPass(match, teamId, passerId, kind);
    }
    return counted;
  }

  private resolvePendingPass(
    match: MatchState,
    receiverId: string,
    countInterception = true,
  ): boolean {
    const pending = this.pendingPasses.get(match.id);
    if (!pending) return false;

    if (receiverId === pending.passerId) {
      const reason: PassFailureReason =
        pending.miscontrolledPlayerIds.size > 0
          ? "RECEIVER_MISCONTROL"
          : "RECOLLECTED";

      if (pending.counted) {
        MatchStatisticsService.recordPassFailure(
          match,
          pending.teamId,
          pending.kind,
          reason,
        );
      }
      this.recordPrediction(match, pending, false, reason);
      this.logPassFailure(
        match,
        pending,
        "RECOLLECTED_BY_PASSER",
        `cause=${reason} ticks=${match.tick - pending.tick}`,
      );
      this.pendingPasses.delete(match.id);
      this.clearPassContestTicks(match.id);
      return false;
    }

    const receiverTeamId = this.getPlayerTeamId(match, receiverId);
    const offsideCandidate =
      match.ball.lastTouchTeamId === pending.teamId &&
      match.tick - pending.tick <= MatchActionService.MAX_OFFSIDE_PASS_AGE_TICKS
        ? pending.offsideCandidates?.get(receiverId)
        : undefined;
    if (receiverTeamId === pending.teamId && offsideCandidate) {
      const receiver = this.findPlayer(match, receiverId);
      if (!receiver) {
        throw new Error(`Missing offside player state: ${receiverId}`);
      }

      const defendingTeamId =
        pending.teamId === match.homeTeam.id
          ? match.awayTeam.id
          : match.homeTeam.id;
      const position = { ...receiver.state.position };
      if (pending.counted) {
        MatchStatisticsService.recordPassFailure(
          match,
          pending.teamId,
          pending.kind,
          "OFFSIDE",
        );
      }
      this.recordPrediction(match, pending, false, "OFFSIDE");
      MatchStatisticsService.recordOffside(
        match,
        pending.teamId,
        receiverId,
        offsideCandidate.defensiveLinePlayerIds,
        offsideCandidate.lastDefenderId,
      );
      match.events.push({
        type: "OFFSIDE",
        tick: match.tick,
        minute: match.clock.minute,
        second: match.clock.second,
        teamId: pending.teamId,
        playerId: receiverId,
        defendingTeamId,
        position,
      });

      this.pendingPasses.delete(match.id);
      this.lastCompletedPasses.delete(match.id);
      this.clearPassContestTicks(match.id);
      this.resetBall(match);
      match.ball.position = position;
      match.restart = {
        type: "FREE_KICK",
        teamId: defendingTeamId,
        position,
        indirect: true,
      };
      this.updatePossessionFlags(match);
      return true;
    }

    if (receiverTeamId === pending.teamId) {
      this.recordPrediction(match, pending, true);
      if (pending.counted) {
        MatchStatisticsService.completePass(
          match,
          pending.teamId,
          pending.passerId,
          pending.kind,
        );
      }
      this.onPassCompleted?.(pending.teamId);

      this.lastCompletedPasses.set(match.id, {
        passerId: pending.passerId,
        receiverId,
        teamId: pending.teamId,
        tick: match.tick,
      });
    } else {
      const intended = pending.receiverId
        ? this.findPlayer(match, pending.receiverId)
        : undefined;
      const reason: PassFailureReason =
        pending.receiverId === null
          ? "UNTARGETED"
          : pending.miscontrolledPlayerIds.has(pending.receiverId)
            ? "RECEIVER_MISCONTROL"
            : intended &&
                PitchService.getDistance(
                  match.ball.position,
                  intended.state.position,
                ) <= 3
              ? "WON_AT_RECEIVER"
              : "IN_LANE";

      if (pending.counted) {
        MatchStatisticsService.recordPassFailure(
          match,
          pending.teamId,
          pending.kind,
          reason,
        );
      }
      this.recordPrediction(match, pending, false, reason);
      this.logPassFailure(
        match,
        pending,
        "INTERCEPTED",
        `cause=${reason} interceptor=${this.findPlayer(match, receiverId)?.player.name ?? receiverId}`,
      );
      const isKeeper =
        this.findPlayer(match, receiverId)?.player.position === "GK";
      const cutOut = reason === "IN_LANE";

      if (
        pending.counted &&
        countInterception &&
        !isKeeper &&
        cutOut &&
        pending.miscontrolledPlayerIds.size === 0 &&
        match.tick - pending.tick <= 30
      ) {
        MatchStatisticsService.recordInterception(
        match,
        receiverTeamId,
        receiverId,
      );
      }
      this.lastCompletedPasses.delete(match.id);
    }

    this.pendingPasses.delete(match.id);
    this.clearPassContestTicks(match.id);
    return false;
  }

  private recordPrediction(
    match: MatchState,
    pending: PendingPass,
    completed: boolean,
    reason?: PassFailureReason,
  ): void {
    if (pending.predicted === undefined) return;

    MatchStatisticsService.recordPassPrediction(
      match,
      pending.teamId,
      pending.predicted,
      completed,
      reason,
    );
  }

  private logPassFailure(
    match: MatchState,
    pending: PendingPass,
    reason: string,
    details: string,
  ): void {
    const passer = this.findPlayer(match, pending.passerId)?.player.name ??
      pending.passerId;
    const receiver = pending.receiverId
      ? this.findPlayer(match, pending.receiverId)?.player.name ??
        pending.receiverId
      : "unspecified";

    //debugLog(
    //  `[pass] failed match=${match.id} tick=${match.tick} kind=${pending.kind} passer=${passer} intendedReceiver=${receiver} reason=${reason} ${details}`,
   // );
  }

  private getDecisionPlayers(
    team: Team,
    teamState: TeamMatchState,
  ): DecisionPlayer[] {
    return team.players.flatMap((player) => {
      const state = teamState.playerStates[player.id];
      return state && !state.sentOff ? [{ player, state }] : [];
    });
  }

  private getTeamState(
    match: MatchState,
    teamId: string,
  ): TeamMatchState {
    if (teamId === match.homeTeam.id) return match.homeTeamState;
    if (teamId === match.awayTeam.id) return match.awayTeamState;
    throw new Error(`Unknown team: ${teamId}`);
  }

  private setLastTouchTeamId(match: MatchState, teamId: string): void {
    const pending = this.pendingPasses.get(match.id);
    if (pending && pending.teamId !== teamId) {
      pending.offsideCandidates = undefined;
    }

    match.ball.lastTouchTeamId = teamId;
  }

  private invalidateOffsideCandidatesAfterOpponentTouch(
    match: MatchState,
  ): void {
    const pending = this.pendingPasses.get(match.id);
    if (pending && match.ball.lastTouchTeamId !== pending.teamId) {
      pending.offsideCandidates = undefined;
    }
  }

  private getOffsideCandidates(
    match: MatchState,
    team: Team,
    teamState: TeamMatchState,
    passerId: string,
  ): Map<string, OffsideCandidateSnapshot> {
    const isHome = team.id === match.homeTeam.id;
    const defendingTeam = isHome ? match.awayTeam : match.homeTeam;
    const defendingState = isHome
      ? match.awayTeamState
      : match.homeTeamState;
    const direction = isHome ? match.homeDirection : match.awayDirection;
    const defensiveLine = this.getDecisionPlayers(
      defendingTeam,
      defendingState,
    ).filter(({ player }) =>
      player.position === "CB" ||
      player.position === "LB" ||
      player.position === "RB" ||
      (defendingTeam.formation.name === "3-4-3" &&
        (player.position === "LAM" || player.position === "RAM")),
    );

    return OffsideService.findCandidates(
      this.getDecisionPlayers(team, teamState),
      passerId,
      match.ball.position,
      direction,
      this.getDecisionPlayers(defendingTeam, defendingState),
      defensiveLine,
    );
  }

  private findPlayer(
    match: MatchState,
    playerId: string,
  ): DecisionPlayer | undefined {
    for (const [team, state] of [
      [match.homeTeam, match.homeTeamState],
      [match.awayTeam, match.awayTeamState],
    ] as const) {
      const player = team.players.find((candidate) => candidate.id === playerId);
      const playerState = state.playerStates[playerId];
      if (player && playerState) return { player, state: playerState };
    }
    return undefined;
  }

  private rollShotSave(
    match: MatchState,
    goalkeeperId: string,
    goalkeeperState: PlayerMatchState,
    context: GoalkeeperContext,
    predictedShot: PredictedShot,
    saveType: GoalkeeperSaveType,
  ): boolean {
    const shot = this.pendingShots.get(match.id);
    const key = shot ? `${shot.shooterId}:${shot.tick}` : null;

    if (key !== null) {
      const previous = this.saveRolls.get(goalkeeperId);
      if (previous?.key === key) return previous.successful;
      this.drainStamina(
        goalkeeperState,
        STAMINA_CONSTANTS.GOALKEEPER_SAVE_ATTEMPT_COST,
      );
    }

    const saveContext = {
      ...context,
      goalkeeper: {
        ...context.goalkeeper,
        stamina: goalkeeperState.stamina,
      },
    };
    const result = this.goalkeeperSave.evaluateSave(
      saveContext,
      predictedShot,
      saveType,
      Boolean(shot?.isPenalty),
    );

    if (shot && shot.teamId !== this.getPlayerTeamId(match, goalkeeperId)) {
      shot.rollChance = result.saveChance;
      shot.rollSucceeded = result.successful;
    }

    if (key !== null) {
      this.saveRolls.set(goalkeeperId, { key, successful: result.successful });
    }

    return result.successful;
  }


  private recordGoalkeeperSave(
    match: MatchState,
    teamId: string,
    goalkeeperId: string,
  ): void {
    const shot = this.pendingShots.get(match.id);

    if (
      shot !== undefined &&
      shot.teamId !== teamId &&
      match.tick - shot.tick <= MatchActionService.SHOT_WINDOW_TICKS
    ) {
      if (shot.isPenalty) this.resolvePenaltyOutcome(match, "SAVED");
      MatchStatisticsService.recordSave(match, teamId, goalkeeperId);
      if (shot.xgot !== undefined) {
        MatchStatisticsService.recordKeeperXgot(
          match,
          teamId,
          goalkeeperId,
          shot.xgot,
          "SAVED",
          Boolean(shot.isPenalty),
          shot.keeperOut,
        );
      }
      MatchStatisticsService.recordKeeperShot(
          match,
          teamId,
          "SAVED",
          shot.rollChance,
          undefined,
          shot.keeperOut,
          shot.shotDistance,
        );
      this.pendingShots.delete(match.id);
    }
  }

  private isWithinSaveContact(
    state: PlayerMatchState,
    match: MatchState,
  ): boolean {
    return PitchService.getDistance(state.position, match.ball.position) <= 1.5;
  }

  private resolvePitchBoundary(
    match: MatchState,
    previousPosition: Vector2D,
    previousHeight: number,
  ): void {
    const currentPosition = match.ball.position;

    if (match.ball.possessionPlayerId !== null) {
      match.ball.position = PitchService.clampPosition(currentPosition);
      return;
    }

    const boundaryExit = this.getBoundaryExit(previousPosition, currentPosition);
    const crossedRight =
      previousPosition.x < PITCH_DIMENSIONS.length &&
      currentPosition.x >= PITCH_DIMENSIONS.length;

    const crossedLeft =
      previousPosition.x > 0 &&
      currentPosition.x <= 0;

    if (
      (crossedRight || crossedLeft) &&
      boundaryExit?.type !== "TOUCHLINE"
    ) {
      const goalX = crossedRight ? PITCH_DIMENSIONS.length : 0;

      const denominator = currentPosition.x - previousPosition.x;

      const t = denominator === 0
        ? 0
        : (goalX - previousPosition.x) / denominator;

      const crossingY =
        previousPosition.y +
        (currentPosition.y - previousPosition.y) * t;

      const crossingHeight =
        previousHeight +
        (match.ball.height - previousHeight) * t;

      const goalMinY =
        (PITCH_DIMENSIONS.width - PITCH_DIMENSIONS.goalWidth) / 2;

      const goalMaxY =
        (PITCH_DIMENSIONS.width + PITCH_DIMENSIONS.goalWidth) / 2;

      const insideGoalMouth =
        crossingY >= goalMinY &&
        crossingY <= goalMaxY;

      const insideGoalHeight =
        crossingHeight >= 0 &&
        crossingHeight <= PITCH_DIMENSIONS.goalHeight;

      if (insideGoalMouth && insideGoalHeight) {
        const scoringDirection: PlayingDirection = crossedRight
          ? "LEFT_TO_RIGHT"
          : "RIGHT_TO_LEFT";

        const scoringTeamState =
          match.homeDirection === scoringDirection
            ? match.homeTeamState
            : match.awayTeamState;

        const scoringTeamId =
          scoringTeamState === match.homeTeamState
            ? match.homeTeam.id
            : match.awayTeam.id;

        // Only a recent shot by the scoring team earns a scorer and assist.
        const pendingShot = this.pendingShots.get(match.id);
        const liveShot =
          pendingShot !== undefined &&
          pendingShot.teamId === scoringTeamId &&
          match.tick - pendingShot.tick <= MatchActionService.SHOT_WINDOW_TICKS
            ? pendingShot
            : undefined;

        if (liveShot || MatchActionService.ALLOW_NON_SHOT_GOALS) {
          if (liveShot) {
            if (liveShot.isPenalty) {
              this.resolvePenaltyOutcome(match, "SCORED");
            }
            const scoredByHome = scoringTeamId === match.homeTeam.id;
            const defendingTeam = scoredByHome ? match.awayTeam : match.homeTeam;
            const defendingState = scoredByHome
              ? match.awayTeamState
              : match.homeTeamState;
            const goalkeeper = defendingTeam.players.find(
              (player) => player.position === "GK",
            );
            const goalkeeperStateBeforeDismissal = goalkeeper
              ? defendingState.playerStates[goalkeeper.id]
              : undefined;
            const goalkeeperState = goalkeeperStateBeforeDismissal?.sentOff
              ? undefined
              : goalkeeperStateBeforeDismissal;
            const gap = goalkeeperState
              ? PitchService.getDistance(goalkeeperState.position, {
                  x: goalX,
                  y: crossingY,
                })
              : undefined;

            const outcome: KeeperShotOutcome = !liveShot.onTarget
              ? "GOAL_UNPREDICTED"
              : liveShot.rollSucceeded === undefined
                ? liveShot.keeperDived
                  ? liveShot.firstDiveGap !== undefined &&
                    liveShot.firstDiveGap > DIVE_CONSTANTS.MAX_DIVE_DISTANCE
                    ? "GOAL_DIVE_TOO_FAR"
                    : "GOAL_DIVE_TOO_LATE"
                  : "GOAL_NO_ATTEMPT"
                : liveShot.rollSucceeded
                  ? "GOAL_NO_CONTACT"
                  : "GOAL_ROLL_FAILED";

              if (goalkeeperState) {
                MatchStatisticsService.recordKeeperShot(
                  match,
                  defendingTeam.id,
                  outcome,
                  liveShot.rollChance,
                  gap,
                  liveShot.keeperOut,
                  liveShot.shotDistance,
                );
                if (liveShot.xgot !== undefined) {
                  MatchStatisticsService.recordKeeperXgot(
                    match,
                    defendingTeam.id,
                    goalkeeperState.playerId,
                    liveShot.xgot,
                    "GOAL",
                    Boolean(liveShot.isPenalty),
                    liveShot.keeperOut,
                  );
                }
              }

              if (liveShot.shotDistance !== undefined) {
                MatchStatisticsService.recordGoalByDistance(
                  match,
                  scoringTeamId,
                  liveShot.shotDistance,
                );
              }
          }

          scoringTeamState.score++;

          MatchStatisticsService.recordGoal(
            match,
            scoringTeamId,
            liveShot?.shooterId,
            liveShot?.xg,
            liveShot?.isPenalty,
          );

          

          if (liveShot?.assistPlayerId) {
            MatchStatisticsService.recordAssist(match, liveShot.assistPlayerId);
          }

          match.events.push({
            type: "GOAL",
            tick: match.tick,
            minute: match.clock.minute,
            second: match.clock.second,
            teamId: scoringTeamId,
            scorerId: liveShot?.shooterId ?? null,
            assistPlayerId: liveShot?.assistPlayerId ?? null,
          });

          this.pendingShots.delete(match.id);
          this.pendingPasses.delete(match.id);
          this.clearPassContestTicks(match.id);
          this.lastCompletedPasses.delete(match.id);
          this.resetBall(match);
          const concedingTeam =
            scoringTeamId === match.homeTeam.id
              ? match.awayTeam
              : match.homeTeam;
          match.restart = {
            type: "KICK_OFF",
            teamId: concedingTeam.id,
            position: {
              x: PITCH_DIMENSIONS.length / 2,
              y: PITCH_DIMENSIONS.width / 2,
            },
          };
          return;
        }
      }
    }

    if (boundaryExit) {
      if (boundaryExit.type === "TOUCHLINE") {
        const penaltyShot = this.pendingShots.get(match.id);
        if (penaltyShot?.isPenalty) {
          this.resolvePenaltyOutcome(match, "MISSED");
          this.pendingShots.delete(match.id);
        }
        const inwardDirection = boundaryExit.position.y === 0 ? 1 : -1;
        match.ball.position = {
          ...boundaryExit.position,
          y: boundaryExit.position.y + inwardDirection * 0.5,
        };
        match.ball.velocity.x *= 0.25;
        match.ball.velocity.y = 0;
        match.ball.height = 0;
        match.ball.verticalVelocity = 0;
        return;
      }

      const pending = this.pendingPasses.get(match.id);
      if (pending) {
        this.logPassFailure(
          match,
          pending,
          "BALL_OUT_OF_PLAY",
          `position=(${currentPosition.x.toFixed(2)},${currentPosition.y.toFixed(2)})`,
        );
        if (pending.counted) {
          MatchStatisticsService.recordPassFailure(
            match,
            pending.teamId,
            pending.kind,
            "OUT_OF_PLAY",
          );
        }
        this.recordPrediction(match, pending, false, "OUT_OF_PLAY");
        this.pendingPasses.delete(match.id);
        this.clearPassContestTicks(match.id);
      }

      this.lastCompletedPasses.delete(match.id);
      const pendingShot = this.pendingShots.get(match.id);
      if (pendingShot?.isPenalty) {
        this.resolvePenaltyOutcome(match, "MISSED");
      }
      this.pendingShots.delete(match.id);

      const lastTouchTeamId =
        match.ball.lastTouchTeamId ??
        pending?.teamId ??
        pendingShot?.teamId;
      const restart = this.getRestart(match, boundaryExit, lastTouchTeamId);

      match.ball.position = PitchService.clampPosition(boundaryExit.position);
      match.ball.velocity = { x: 0, y: 0 };
      match.ball.verticalVelocity = 0;
      match.ball.height = 0;
      match.ball.possessionPlayerId = null;
      match.ball.possessionTeamId = null;
      match.restart = restart;

      if (restart) {
        //debugLog(
         // `[restart] type=${restart.type} team=${restart.teamId} position=(${restart.position.x.toFixed(2)},${restart.position.y.toFixed(2)})`,
       // );
      }
    }
  }

  private getBoundaryExit(
    previous: Vector2D,
    current: Vector2D,
  ): { type: "GOAL_LINE" | "TOUCHLINE"; position: Vector2D } | null {
    const exits: Array<{
      type: "GOAL_LINE" | "TOUCHLINE";
      time: number;
      position: Vector2D;
    }> = [];
    const delta = { x: current.x - previous.x, y: current.y - previous.y };

    if (current.x < 0 && delta.x < 0) {
      const time = -previous.x / delta.x;
      exits.push({
        type: "GOAL_LINE",
        time,
        position: { x: 0, y: previous.y + delta.y * time },
      });
    } else if (current.x > PITCH_DIMENSIONS.length && delta.x > 0) {
      const time = (PITCH_DIMENSIONS.length - previous.x) / delta.x;
      exits.push({
        type: "GOAL_LINE",
        time,
        position: {
          x: PITCH_DIMENSIONS.length,
          y: previous.y + delta.y * time,
        },
      });
    }

    if (current.y < 0 && delta.y < 0) {
      const time = -previous.y / delta.y;
      exits.push({
        type: "TOUCHLINE",
        time,
        position: { x: previous.x + delta.x * time, y: 0 },
      });
    } else if (current.y > PITCH_DIMENSIONS.width && delta.y > 0) {
      const time = (PITCH_DIMENSIONS.width - previous.y) / delta.y;
      exits.push({
        type: "TOUCHLINE",
        time,
        position: {
          x: previous.x + delta.x * time,
          y: PITCH_DIMENSIONS.width,
        },
      });
    }

    return exits.sort((a, b) => a.time - b.time)[0] ?? null;
  }

  private getRestart(
    match: MatchState,
    exit: { type: "GOAL_LINE" | "TOUCHLINE"; position: Vector2D },
    lastTouchTeamId: string | null | undefined,
  ): SetPieceRestart | null {
    if (!lastTouchTeamId) return null;

    const lastTouchTeam = [match.homeTeam, match.awayTeam].find(
      (team) => team.id === lastTouchTeamId,
    );
    if (!lastTouchTeam) return null;

    const otherTeam =
      lastTouchTeam.id === match.homeTeam.id ? match.awayTeam : match.homeTeam;

    if (exit.type === "TOUCHLINE") {
      return {
        type: "THROW_IN",
        teamId: otherTeam.id,
        position: exit.position,
      };
    }

    const goalDirection: PlayingDirection =
      exit.position.x === PITCH_DIMENSIONS.length
        ? "LEFT_TO_RIGHT"
        : "RIGHT_TO_LEFT";
    const attackingTeam =
      match.homeDirection === goalDirection ? match.homeTeam : match.awayTeam;
    const defendingTeam =
      attackingTeam.id === match.homeTeam.id ? match.awayTeam : match.homeTeam;

    if (lastTouchTeam.id !== defendingTeam.id) return null; 

    return {
      type: "CORNER",
      teamId: attackingTeam.id,
      position: {
        x: exit.position.x,
        y:
          exit.position.y <= PITCH_DIMENSIONS.width / 2
            ? 0
            : PITCH_DIMENSIONS.width,
      },
    };
  }

  private takeRestart(match: MatchState): void {
    const restart = match.restart;
    if (!restart) return;

    const isHome = restart.teamId === match.homeTeam.id;
    const team = isHome
      ? match.homeTeam
      : restart.teamId === match.awayTeam.id
        ? match.awayTeam
        : undefined;
    const teamState = isHome
      ? match.homeTeamState
      : restart.teamId === match.awayTeam.id
        ? match.awayTeamState
        : undefined;
    if (!team || !teamState) {
      throw new Error(`Unknown restart team ${restart.teamId}`);
    }

    let taker: Player | undefined;
    if (
      restart.type === "PENALTY" ||
      restart.type === "FREE_KICK" ||
      restart.type === "CORNER"
    ) {
      taker = this.getSetPieceTaker(
        team,
        teamState,
        restart.type,
        restart.takerId,
      );
    } else if (restart.type === "THROW_IN") {
      taker =
        this.getActivePlayer(team, teamState, restart.takerId) ??
        this.selectThrowInTaker(team, teamState);
    } else {
      taker =
        this.getActivePlayer(team, teamState, restart.takerId) ??
        this.getActivePlayer(team, teamState, team.tactics.setPieceTakerId) ??
        this.getSetPieceTaker(team, teamState, "CORNER");
    }
    if (!taker) {
      throw new Error(
        `${team.name} has no valid taker for ${restart.type.toLowerCase()}`,
      );
    }
    restart.takerId = taker.id;

    const takerState = teamState.playerStates[taker.id];
    if (!takerState) {
      throw new Error(`No match state found for set-piece taker ${taker.name}`);
    }

    takerState.position = { ...restart.position };
    takerState.targetPosition = null;
    takerState.isMoving = false;
    takerState.currentAction = "IDLE";
    this.ballInteraction.assignPossession(taker.id, team.id, match.ball);
    match.ball.position = { ...restart.position };

    if (restart.type === "PENALTY") {
      this.executePenaltyRestart(match, team, teamState, taker, takerState);
      match.restart = null;
      return;
    }

    if (restart.type === "CORNER" || restart.type === "FREE_KICK") {
      this.executeCrossRestart(match, team, teamState, taker, takerState, restart);
      match.restart = null;
      return;
    }

    const direction = isHome ? match.homeDirection : match.awayDirection;
    const teammates = this.getDecisionPlayers(team, teamState).filter(
      ({ player }) => player.id !== taker.id,
    );
    const receiver = restart.type === "THROW_IN"
      ? teammates.sort(
          (a, b) =>
            PitchService.getDistance(a.state.position, restart.position) -
            PitchService.getDistance(b.state.position, restart.position),
        )[0]
      : teammates.find(
          ({ player }) => player.id === restart.receiverIds?.[0],
        ) ?? teammates.sort(
          (a, b) =>
            PitchService.getDistance(a.state.position, restart.position) -
            PitchService.getDistance(b.state.position, restart.position),
        )[0];

    if (!receiver) {
      throw new Error(`${team.name} has no receiver for ${restart.type.toLowerCase()}`);
    }

    const result = this.passing.executePass(
      taker,
      takerState,
      team.id,
      match.ball,
      {
        type: "SHORT",
        targetPosition: receiver.state.position,
        targetPlayerId: receiver.player.id,
      },
      receiver.state,
    );

    if (!result.successful) {
      throw new Error(
        `Failed to take ${restart.type.toLowerCase()} for ${team.name}: ${result.message ?? "unknown error"}`,
      );
    }

    this.setLastTouchTeamId(match, team.id);
    this.lockOut(match, taker.id);
    takerState.currentAction = "PASSING";
    const counted = this.recordPassAttempt(
      match,
      team.id,
      taker.id,
      "SHORT",
    );
    this.pendingPasses.set(match.id, {
      passerId: taker.id,
      receiverId: receiver.player.id,
      teamId: team.id,
      tick: match.tick,
      kind: "SHORT",
      counted,
      miscontrolledPlayerIds: new Set(),
    });

    match.restart = null;
  }

  private getCornerPlan(
    attacking: Team,
    attackingState: TeamMatchState,
    defending: Team,
    defendingState: TeamMatchState,
    restart: SetPieceRestart,
  ) {
    const outfield = (team: Team, state: TeamMatchState) =>
      this.getDecisionPlayers(team, state).filter(
        ({ player }) =>
          player.position !== "GK" && player.id !== restart.takerId,
      );

    return CornerKickService.plan({
      corner: restart.position,
      attackers: outfield(attacking, attackingState),
      defenders: outfield(defending, defendingState),
      delivery: attacking.tactics.cornerDelivery ?? "MIXED",
      defence: defending.tactics.cornerDefence ?? "MIXED",
      playersInBox: attacking.tactics.cornerAttackersInBox ?? 6,
      counterPlayers: defending.tactics.cornerCounterPlayers ?? 1,
    });
  }

  private takeCorner(
    match: MatchState,
    team: Team,
    teamState: TeamMatchState,
    taker: Player,
    takerState: PlayerMatchState,
    restart: SetPieceRestart,
  ): boolean {
    const isHome = team.id === match.homeTeam.id;
    const plan = this.getCornerPlan(
      team,
      teamState,
      isHome ? match.awayTeam : match.homeTeam,
      isHome ? match.awayTeamState : match.homeTeamState,
      restart,
    );
    const delivery = team.tactics.cornerDelivery ?? "MIXED";
    let receiverId: string | null = plan.shortOptionId ?? null;
    let kind: PassKind = "SHORT";

    if (receiverId) {
      const receiver = teamState.playerStates[receiverId];
      if (!receiver) return false;
      const result = this.passing.executePass(
        taker,
        takerState,
        team.id,
        match.ball,
        {
          type: "SHORT",
          targetPosition: receiver.position,
          targetPlayerId: receiverId,
        },
        receiver,
      );
      if (!result.successful) return false;
    } else {
      const target = CornerKickService.chooseTarget(
        delivery,
        restart.position,
        this.random(),
      );
      const goal = { x: restart.position.x, y: PITCH_DIMENSIONS.width / 2 };
      const result = this.crossing.execute(taker, team.id, match.ball, {
        type: CrossingService.typeFor(restart.position, goal, target),
        targetPosition: target,
        pressure: 0,
        crossingSkill:
          (taker.attributes.setPiece + taker.attributes.crossing) / 2,
      });
      if (!result.successful) return false;

      kind = "CROSS";
      receiverId =
        [...plan.attack].sort(
          (a, b) =>
            PitchService.getDistance(a[1].run, target) -
            PitchService.getDistance(b[1].run, target),
        )[0]?.[0] ?? null;

      this.cornerRuns.set(match.id, {
        until: match.tick + 50,
        targets: new Map(
          [...plan.attack, ...plan.defend].map(([id, job]) => [id, job.run]),
        ),
      });
    }

    this.setLastTouchTeamId(match, team.id);
    this.lockOut(match, taker.id);
    takerState.currentAction = "PASSING";
    const counted = this.recordPassAttempt(match, team.id, taker.id, kind);
    this.pendingPasses.set(match.id, {
      passerId: taker.id,
      receiverId,
      teamId: team.id,
      tick: match.tick,
      kind,
      counted,
      miscontrolledPlayerIds: new Set(),
    });
    return true;
  }

  private executeCrossRestart(
    match: MatchState,
    team: Team,
    teamState: TeamMatchState,
    taker: Player,
    takerState: PlayerMatchState,
    restart: SetPieceRestart,
  ): void {
    if (
      restart.type === "CORNER" &&
      this.takeCorner(match, team, teamState, taker, takerState, restart)
    ) {
      return;
    }

    const isHome = team.id === match.homeTeam.id;
    const opponents = isHome ? match.awayTeam : match.homeTeam;
    const opponentState = isHome ? match.awayTeamState : match.homeTeamState;
    const direction = isHome ? match.homeDirection : match.awayDirection;
    const context = this.createDecisionContext(
      match,
      taker,
      takerState,
      team,
      teamState,
      opponents,
      opponentState,
      direction,
    );

    if (
      restart.type === "FREE_KICK" &&
      !restart.indirect &&
      this.shouldShootFreeKick(taker, takerState, context.goalPosition)
    ) {
      const executionSkill =
        (taker.attributes.setPiece + taker.attributes.shooting) / 2;
      const successful = this.executeShot(
        match,
        team,
        taker,
        takerState,
        context,
        "FOOT",
        undefined,
        executionSkill,
        context.goalPosition,
        "PLACED",
      );
      if (!successful) {
        throw new Error(`Failed to take a direct free kick for ${team.name}`);
      }
      return;
    }

    const zones = CrossingService.getZones(takerState.position, context.goalPosition);
    const targets = zones
      .map((zone) => ({
        zone,
        score: this.crossEvaluation.evaluate(
          context,
          {
            action: "CROSS",
            score: 0,
            targetPosition: zone.point,
            reasoning: ["Set-piece delivery"],
          },
          restart.type === "CORNER",
        ),
      }))
      .sort((a, b) => b.score - a.score);

    if (targets.length === 0) {
      throw new Error(`No crossing target available for ${team.name}`);
    }

    const nearestOpponent = context.opponents.reduce(
      (nearest, opponent) =>
        Math.min(
          nearest,
          PitchService.getDistance(takerState.position, opponent.state.position),
        ),
      Infinity,
    );
    const crossingSkill = restart.type === "CORNER"
      ? (taker.attributes.setPiece + taker.attributes.crossing) / 2
      : (
          taker.attributes.setPiece +
          taker.attributes.crossing +
          taker.attributes.passing
        ) / 3;
    let result: ReturnType<CrossingService["execute"]> | undefined;
    for (const { zone } of targets) {
      result = this.crossing.execute(taker, team.id, match.ball, {
        type: CrossingService.typeFor(
          takerState.position,
          context.goalPosition,
          zone.point,
        ),
        targetPosition: zone.point,
        pressure: CrossingService.pressureFrom(nearestOpponent),
        crossingSkill,
      });
      if (result.successful) break;
    }

    if (!result?.successful) {
  const MIN_FALLBACK_DISTANCE = 8;

  const candidates = this.getDecisionPlayers(team, teamState)
    .filter(({ player }) => player.id !== taker.id && player.position !== "GK")
    .map((candidate) => ({
      ...candidate,
      distance: PitchService.getDistance(
        candidate.state.position,
        takerState.position,
      ),
    }))
    // Prefer receivers far enough away, then nearest first.
    .sort(
      (a, b) =>
        Number(a.distance < MIN_FALLBACK_DISTANCE) -
          Number(b.distance < MIN_FALLBACK_DISTANCE) ||
        a.distance - b.distance,
    );

  let delivered = false;

  for (const receiver of candidates) {
    const fallbackCross = this.crossing.execute(taker, team.id, match.ball, {
      type: "FLOATED",
      targetPosition: receiver.state.position,
      pressure: CrossingService.pressureFrom(nearestOpponent),
      crossingSkill,
    });

    if (fallbackCross.successful) {
      result = fallbackCross;
      delivered = true;
      break;
    }

    const fallbackPass = this.passing.executePass(
      taker,
      takerState,
      team.id,
      match.ball,
      {
        type: "SHORT",
        targetPosition: receiver.state.position,
        targetPlayerId: receiver.player.id,
        pressure: CrossingService.pressureFrom(nearestOpponent),
        executionSkill: crossingSkill,
      },
      receiver.state,
    );

    if (fallbackPass.successful) {
      this.setLastTouchTeamId(match, team.id);
      this.lockOut(match, taker.id);
      takerState.currentAction = "PASSING";
      const counted = this.recordPassAttempt(
        match,
        team.id,
        taker.id,
        "SHORT",
      );
      this.pendingPasses.set(match.id, {
        passerId: taker.id,
        receiverId: receiver.player.id,
        teamId: team.id,
        tick: match.tick,
        kind: "SHORT",
        counted,
        miscontrolledPlayerIds: new Set(),
        offsideCandidates:
          restart.type === "FREE_KICK"
            ? this.getOffsideCandidates(match, team, teamState, taker.id)
            : undefined,
      });
      return;
    }
  }

  if (!delivered || !result?.successful) {
    // Last resort: don't crash the simulation. The taker keeps the ball
    // and play continues from the normal decision engine.
    takerState.currentAction = "IDLE";
    return;
  }
}

    this.setLastTouchTeamId(match, team.id);
    this.lockOut(match, taker.id);
    takerState.currentAction = "PASSING";
    const receiver = this.getDecisionPlayers(team, teamState)
      .filter(({ player }) => player.id !== taker.id && player.position !== "GK")
      .map((candidate) => ({
        ...candidate,
        distance: PitchService.getDistance(
          candidate.state.position,
          result.targetPosition,
        ),
      }))
      .filter((candidate) => candidate.distance <= 8)
      .sort((a, b) => a.distance - b.distance)[0];

    const counted = this.recordPassAttempt(
      match,
      team.id,
      taker.id,
      "CROSS",
    );
    this.pendingPasses.set(match.id, {
      passerId: taker.id,
      receiverId: receiver?.player.id ?? null,
      teamId: team.id,
      tick: match.tick,
      kind: "CROSS",
      counted,
      miscontrolledPlayerIds: new Set(),
      offsideCandidates:
        restart.type === "FREE_KICK"
          ? this.getOffsideCandidates(match, team, teamState, taker.id)
          : undefined,
    });
  }

  private shouldShootFreeKick(
    taker: Player,
    takerState: PlayerMatchState,
    goalPosition: Vector2D,
  ): boolean {
    const distance = PitchService.getDistance(
      takerState.position,
      goalPosition,
    );
    if (distance > MatchActionService.FREE_KICK_WALL_RANGE) return false;

    const proximity = 1 - distance / MatchActionService.FREE_KICK_WALL_RANGE;
    const centrality = Math.max(
      0,
      1 - Math.abs(takerState.position.y - goalPosition.y) /
        (PITCH_DIMENSIONS.width / 2),
    );
    const skill = (taker.attributes.setPiece + taker.attributes.shooting) / 40;
    const shotChance = Math.min(
      0.8,
      0.05 + proximity * 0.25 + centrality * 0.18 + skill * 0.2,
    );

    return this.random() < shotChance;
    }

  private executePenaltyRestart(
    match: MatchState,
    team: Team,
    teamState: TeamMatchState,
    taker: Player,
    takerState: PlayerMatchState,
  ): void {
    const isHome = team.id === match.homeTeam.id;
    const opponents = isHome ? match.awayTeam : match.homeTeam;
    const opponentState = isHome ? match.awayTeamState : match.homeTeamState;
    const direction = isHome ? match.homeDirection : match.awayDirection;
    const context = this.createDecisionContext(
      match,
      taker,
      takerState,
      team,
      teamState,
      opponents,
      opponentState,
      direction,
    );
    const goalPosition = context.goalPosition;
    const targetPosition = {
      x: goalPosition.x,
      y:
        goalPosition.y +
        (this.random() - 0.5) * (PITCH_DIMENSIONS.goalWidth - 1),
    };
    const executionSkill =
      (taker.attributes.setPiece + taker.attributes.shooting) / 2;

    const penaltyEvent = this.findPendingPenaltyEvent(match);
    if (!penaltyEvent) {
      throw new Error("Cannot take a penalty without an awarded penalty event");
    }
    penaltyEvent.takerId = taker.id;

    const successful = this.executeShot(
      match,
      team,
      taker,
      takerState,
      context,
      "FOOT",
      undefined,
      executionSkill,
      targetPosition,
      "PLACED",
      true,
    );
    if (!successful) {
      this.resolvePenaltyOutcome(match, "FAILED");
      return;
    }

    MatchStatisticsService.recordPenaltyAttempt(match, team.id, taker.id);
  }

  private findPendingPenaltyEvent(
    match: MatchState,
  ): Extract<MatchState["events"][number], { type: "PENALTY" }> | undefined {
    for (let index = match.events.length - 1; index >= 0; index--) {
      const event = match.events[index];
      if (event?.type === "PENALTY" && event.outcome === "AWARDED") {
        return event;
      }
    }
    return undefined;
  }

  private resolvePenaltyOutcome(
    match: MatchState,
    outcome: "SCORED" | "SAVED" | "MISSED" | "BLOCKED" | "FAILED",
  ): void {
    const event = this.findPendingPenaltyEvent(match);
    if (!event || !event.takerId) {
      throw new Error("Cannot resolve a penalty without its awarded event and taker");
    }

    event.outcome = outcome;
    MatchStatisticsService.recordPenaltyOutcome(
      match,
      event.teamId,
      event.takerId,
      outcome,
    );
  }

  private resolvePenaltyOnPossession(
    match: MatchState,
    pendingShot: PendingShot,
    holderId: string,
  ): void {
    const holder = this.findPlayer(match, holderId);
    const outcome = this.getPlayerTeamId(match, holderId) === pendingShot.teamId
      ? "MISSED"
      : holder?.player.position === "GK"
        ? "SAVED"
        : "BLOCKED";
    this.resolvePenaltyOutcome(match, outcome);
  }

  private getConfiguredSetPieceTakerId(
    team: Team,
    type: "PENALTY" | "FREE_KICK" | "CORNER",
  ): string | undefined {
    switch (type) {
      case "PENALTY":
        return team.tactics.penaltyTakerId;
      case "FREE_KICK":
        return team.tactics.freeKickTakerId;
      case "CORNER":
        return team.tactics.cornerTakerId;
    }
  }

  private getActivePlayer(
    team: Team,
    teamState: TeamMatchState,
    playerId: string | undefined,
  ): Player | undefined {
    if (!playerId) return undefined;
    return this.getDecisionPlayers(team, teamState)
      .find(({ player }) => player.id === playerId)?.player;
  }

  private getSetPieceTaker(
    team: Team,
    teamState: TeamMatchState,
    type: "PENALTY" | "FREE_KICK" | "CORNER",
    currentTakerId?: string,
  ): Player | undefined {
    const activeOutfieldPlayers = this.getDecisionPlayers(team, teamState)
      .filter(({ player }) => player.position !== "GK");
    const configuredTakerId = this.getConfiguredSetPieceTakerId(team, type);
    const preferredTaker =
      activeOutfieldPlayers.find(
        ({ player }) => player.id === currentTakerId,
      ) ??
      activeOutfieldPlayers.find(
        ({ player }) => player.id === configuredTakerId,
      );
    if (preferredTaker) return preferredTaker.player;

    return [...activeOutfieldPlayers]
      .sort((a, b) => {
        const score = (player: Player) => {
          switch (type) {
            case "PENALTY":
              return player.attributes.shooting + player.attributes.setPiece;
            case "FREE_KICK":
              return (
                player.attributes.setPiece +
                player.attributes.shooting +
                player.attributes.crossing +
                player.attributes.passing
              );
            case "CORNER":
              return player.attributes.setPiece + player.attributes.crossing;
          }
        };
        return score(b.player) - score(a.player);
      })[0]?.player;
  }

  private positionPlayersForRestart(
    match: MatchState,
    restart: SetPieceRestart,
  ): void {
    const attackingTeam =
      restart.teamId === match.homeTeam.id ? match.homeTeam : match.awayTeam;
    const defendingTeam =
      attackingTeam.id === match.homeTeam.id ? match.awayTeam : match.homeTeam;
    const attackingState =
      attackingTeam.id === match.homeTeam.id
        ? match.homeTeamState
        : match.awayTeamState;
    const defendingState =
      defendingTeam.id === match.homeTeam.id
        ? match.homeTeamState
        : match.awayTeamState;
    const attackingDirection =
      attackingTeam.id === match.homeTeam.id
        ? match.homeDirection
        : match.awayDirection;
    const defendingDirection =
      defendingTeam.id === match.homeTeam.id
        ? match.homeDirection
        : match.awayDirection;

    if (restart.type === "KICK_OFF") {
      if (!restart.receiverIds?.length) {
        const receiver = attackingTeam.players
          .filter(
            (player) =>
              player.position !== "GK" &&
              player.id !== attackingTeam.tactics.setPieceTakerId,
          )
          .map((player) => ({
            player,
            state: attackingState.playerStates[player.id],
          }))
          .filter(
            (entry): entry is { player: Player; state: PlayerMatchState } =>
              entry.state !== undefined && !entry.state.sentOff,
          )
          .sort(
            (a, b) =>
              PitchService.getDistance(a.state.position, restart.position) -
              PitchService.getDistance(b.state.position, restart.position),
          )[0]?.player;
        if (receiver) restart.receiverIds = [receiver.id];
      }
      this.positionTeamForKickOff(
        attackingTeam,
        attackingState,
        attackingDirection,
        restart.position,
        true,
        restart.receiverIds?.[0],
      );
      this.positionTeamForKickOff(
        defendingTeam,
        defendingState,
        defendingDirection,
        restart.position,
        false,
        undefined,
      );
      return;
    }

    if (restart.type === "THROW_IN" && !restart.takerId) {
      const taker = this.selectThrowInTaker(attackingTeam, attackingState);
      if (!taker) {
        throw new Error(
          `${attackingTeam.name} has no valid taker for throw_in`,
        );
      }
      restart.takerId = taker.id;
    }

    if (restart.type === "PENALTY") {
      const taker = this.getSetPieceTaker(
        attackingTeam,
        attackingState,
        "PENALTY",
        restart.takerId,
      );
      if (!taker) {
        throw new Error(`${attackingTeam.name} has no active penalty taker`);
      }
      restart.takerId = taker.id;
      this.positionPlayersForPenalty(
        attackingTeam,
        attackingState,
        defendingTeam,
        defendingState,
        attackingDirection,
        restart,
      );
      return;
    }

    if (restart.type === "FREE_KICK" || restart.type === "CORNER") {
      const selectedTaker = this.getSetPieceTaker(
        attackingTeam,
        attackingState,
        restart.type,
        restart.takerId,
      );
      if (selectedTaker) restart.takerId = selectedTaker.id;
      if (!restart.takerId) {
        throw new Error(`${attackingTeam.name} has no active set-piece taker`);
      }
    }

    if (restart.type === "CORNER") {
      const plan = this.getCornerPlan(
        attackingTeam,
        attackingState,
        defendingTeam,
        defendingState,
        restart,
      );

      for (const [jobs, states] of [
        [plan.attack, attackingState],
        [plan.defend, defendingState],
      ] as const) {
        for (const [id, job] of jobs) {
          const state = states.playerStates[id];
          if (state) this.setRestartTarget(state, job.start);
        }
      }

      const taker = attackingState.playerStates[restart.takerId!];
      if (taker) this.setRestartTarget(taker, restart.position);

      const ownKeeper = attackingTeam.players.find(
        (player) => player.position === "GK",
      );
      const keeper = defendingTeam.players.find(
        (player) => player.position === "GK",
      );
      const ownState =
        ownKeeper && attackingState.playerStates[ownKeeper.id];
      const keeperState =
        keeper && defendingState.playerStates[keeper.id];
      if (ownState) {
        this.setRestartTarget(
          ownState,
          this.getOwnGoalPosition(attackingDirection),
        );
      }
      if (keeperState) {
        this.setRestartTarget(keeperState, {
          x: restart.position.x > PITCH_DIMENSIONS.length / 2
            ? PITCH_DIMENSIONS.length - 1
            : 1,
          y: PITCH_DIMENSIONS.width / 2,
        });
      }
      return;
    }

    if (restart.type === "FREE_KICK") {
      this.positionPlayersForFreeKick(
        attackingTeam,
        attackingState,
        defendingTeam,
        defendingState,
        attackingDirection,
        defendingDirection,
        restart,
      );
      return;
    }

    this.positionPlayersForThrowIn(
      attackingTeam,
      attackingState,
      defendingTeam,
      defendingState,
      attackingDirection,
      defendingDirection,
      restart,
    );
  }

  // Stable 0..1 value per player so restart positions don't jitter every tick.
private stableUnit(id: string, salt = 0): number {
  let hash = 2166136261 ^ salt;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 1000) / 1000;
}

private keepAwayFromBall(
  target: Vector2D,
  ball: Vector2D,
  fallbackDirection: Vector2D,
  minDistance: number,
): Vector2D {
  const dx = target.x - ball.x;
  const dy = target.y - ball.y;
  const distance = Math.hypot(dx, dy);
  if (distance >= minDistance) return target;

  const ux = distance > 0.001 ? dx / distance : fallbackDirection.x;
  const uy = distance > 0.001 ? dy / distance : fallbackDirection.y;
  return { x: ball.x + ux * minDistance, y: ball.y + uy * minDistance };
}

  private positionPlayersForFreeKick(
  attackingTeam: Team,
  attackingState: TeamMatchState,
  defendingTeam: Team,
  defendingState: TeamMatchState,
  attackingDirection: PlayingDirection,
  defendingDirection: PlayingDirection,
  restart: SetPieceRestart,
): void {
  const attackSign = attackingDirection === "LEFT_TO_RIGHT" ? 1 : -1;
  const goalPosition = {
    x: attackingDirection === "LEFT_TO_RIGHT" ? PITCH_DIMENSIONS.length : 0,
    y: PITCH_DIMENSIONS.width / 2,
  };
  const ball = restart.position;
  const goalDistance = PitchService.getDistance(ball, goalPosition);
  const towardGoalLength = Math.max(goalDistance, 1);
  const towardGoal = {
    x: (goalPosition.x - ball.x) / towardGoalLength,
    y: (goalPosition.y - ball.y) / towardGoalLength,
  };
  const perpendicular = { x: -towardGoal.y, y: towardGoal.x };
  const shootingRange = goalDistance <= MatchActionService.FREE_KICK_WALL_RANGE;
  const wallDistance = MatchActionService.FREE_KICK_WALL_DISTANCE;

  // ---- Wall (only for kicks in shooting range) ----
  const wallCenter = {
    x: ball.x + towardGoal.x * wallDistance,
    y: ball.y + towardGoal.y * wallDistance,
  };
  const wallSize = goalDistance < 18 ? 5 : goalDistance < 26 ? 4 : 3;
  const wallPlayers = shootingRange
    ? this.getDecisionPlayers(defendingTeam, defendingState)
        .filter(({ player }) => player.position !== "GK")
        .sort(
          (a, b) =>
            PitchService.getDistance(a.state.position, wallCenter) -
            PitchService.getDistance(b.state.position, wallCenter),
        )
        .slice(0, wallSize)
    : [];
  const wallIds = new Set(wallPlayers.map(({ player }) => player.id));

  wallPlayers.forEach(({ state }, index) => {
    const offset = (index - (wallPlayers.length - 1) / 2) * 1.0;
    this.setRestartTarget(state, {
      x: wallCenter.x + perpendicular.x * offset,
      y: wallCenter.y + perpendicular.y * offset,
    });
  });

  // ---- Taker ----
  const taker = attackingTeam.players.find((p) => p.id === restart.takerId);
  if (taker) {
    const state = attackingState.playerStates[taker.id];
    if (state) this.setRestartTarget(state, ball);
  }

  // ---- Attackers ----
  const rolePriority = (position: Player["position"]): number => {
    if (position === "ST") return 0;
    if (["AM", "LAM", "RAM", "LW", "RW"].includes(position)) return 1;
    if (position === "CM") return 2;
    if (position === "DM") return 3;
    return 4; // defenders stay back
  };

  const attackers = this.getDecisionPlayers(attackingTeam, attackingState)
    .filter(({ player }) => player.id !== restart.takerId && player.position !== "GK")
    .sort(
      (a, b) =>
        rolePriority(a.player.position) - rolePriority(b.player.position) ||
        a.player.id.localeCompare(b.player.id),
    );

  const boxCount = shootingRange ? Math.min(5, attackers.length) : 0;
  const boxYOffsets = [0, -7, 7, -13, 13];
  const attackerTargets: Array<{ id: string; target: Vector2D }> = [];

  attackers.forEach(({ player, state }, index) => {
    let target: Vector2D;

    if (index < boxCount) {
      // Crowd the box: staggered depth + width, small stable jitter.
      const depth = 6 + (index % 2) * 4 + this.stableUnit(player.id, 1) * 2;
      const lateral =
        (boxYOffsets[index] ?? 0) + (this.stableUnit(player.id, 2) - 0.5) * 3;
      target = {
        x: goalPosition.x - attackSign * depth,
        y: Math.max(
          6,
          Math.min(PITCH_DIMENSIONS.width - 6, PITCH_DIMENSIONS.width / 2 + lateral),
        ),
      };
    } else {
      // Everyone else keeps their shape instead of forming a line.
      target = { ...state.position };
    }

    target = this.keepAwayFromBall(target, ball, towardGoal, 2);
    attackerTargets.push({ id: player.id, target });
    this.setRestartTarget(state, target);
  });

  // ---- Defenders (non-wall) ----
  const defendingGoal = this.getOwnGoalPosition(defendingDirection);
  const defendingGoalLineX =
    defendingDirection === "LEFT_TO_RIGHT" ? 0 : PITCH_DIMENSIONS.length;

  const defenders = this.getDecisionPlayers(defendingTeam, defendingState).filter(
    ({ player }) => player.position !== "GK" && !wallIds.has(player.id),
  );

  // Only a few defenders man-mark; the rest hold zonally.
  const maxMarkers = shootingRange ? Math.max(boxCount, 3) : 2;
  const available = [...attackerTargets];
  let markers = 0;

  for (const { player, state } of defenders) {
    let nearestIndex = -1;
    let nearestDistance = Infinity;

    if (markers < maxMarkers) {
      available.forEach((candidate, index) => {
        const distance = PitchService.getDistance(state.position, candidate.target);
        if (distance < nearestDistance) {
          nearestDistance = distance;
          nearestIndex = index;
        }
      });
    }

    let target: Vector2D;
    if (nearestIndex >= 0) {
      const [mark] = available.splice(nearestIndex, 1);
      markers++;

      const toGoal = {
        x: defendingGoal.x - mark!.target.x,
        y: defendingGoal.y - mark!.target.y,
      };
      const len = Math.max(Math.hypot(toGoal.x, toGoal.y), 0.001);
      const ux = toGoal.x / len;
      const uy = toGoal.y / len;

      // Vary how tight and on which side each marker stands.
      const goalSide = 1 + this.stableUnit(player.id, 3) * 1.5;
      const lateral = (this.stableUnit(player.id, 4) - 0.5) * 2;
      target = {
        x: mark!.target.x + ux * goalSide - uy * lateral,
        y: mark!.target.y + uy * goalSide + ux * lateral,
      };
    } else {
      // Zonal: hold position (they'll be pushed out of the 9.15m circle below).
      target = { ...state.position };
    }

    target = this.keepAwayFromBall(target, ball, towardGoal, wallDistance);
    this.setRestartTarget(state, target);
  }

  // ---- Defending goalkeeper ----
  const goalkeeper = defendingTeam.players.find((p) => p.position === "GK");
  const goalkeeperState = goalkeeper
    ? defendingState.playerStates[goalkeeper.id]
    : undefined;
  if (goalkeeperState && !goalkeeperState.sentOff) {
    this.setRestartTarget(goalkeeperState, {
      x: defendingGoalLineX + (defendingDirection === "LEFT_TO_RIGHT" ? 1 : -1),
      y: PITCH_DIMENSIONS.width / 2,
    });
  }
}

  private positionPlayersForPenalty(
    attackingTeam: Team,
    attackingState: TeamMatchState,
    defendingTeam: Team,
    defendingState: TeamMatchState,
    attackingDirection: PlayingDirection,
    restart: SetPieceRestart,
  ): void {
    const attackSign = attackingDirection === "LEFT_TO_RIGHT" ? 1 : -1;
    const taker = attackingTeam.players.find(
      (player) => player.id === restart.takerId,
    );
    if (taker) {
      const state = attackingState.playerStates[taker.id];
      if (state) this.setRestartTarget(state, restart.position);
    }

    const goalkeeper = defendingTeam.players.find(
      (player) => player.position === "GK",
    );
    const goalkeeperState = goalkeeper
      ? defendingState.playerStates[goalkeeper.id]
      : undefined;
    if (goalkeeperState && !goalkeeperState.sentOff) {
      this.setRestartTarget(goalkeeperState, {
        x: attackingDirection === "LEFT_TO_RIGHT" ? PITCH_DIMENSIONS.length : 0,
        y: PITCH_DIMENSIONS.width / 2,
      });
    }

    for (const [team, state] of [
      [attackingTeam, attackingState],
      [defendingTeam, defendingState],
    ] as const) {
      const players = this.getDecisionPlayers(team, state).filter(
        ({ player }) =>
          player.position !== "GK" &&
          !(team.id === attackingTeam.id && player.id === restart.takerId),
      );
      for (const [index, { state: playerState }] of players.entries()) {
        const side = index % 5 - 2;
        const row = Math.floor(index / 5);
        this.setRestartTarget(playerState, {
          x: restart.position.x - attackSign * (10 + row * 2),
          y: PITCH_DIMENSIONS.width / 2 + side * 2.5,
        });
      }
    }
  }

  private positionTeamForKickOff(
    team: Team,
    teamState: MatchState["homeTeamState"],
    direction: PlayingDirection,
    center: Vector2D,
    isKickingOff: boolean,
    receiverId: string | undefined,
  ): void {
    const takerId = team.tactics.setPieceTakerId;

    for (const player of team.players) {
      const state = teamState.playerStates[player.id];
      if (!state) continue;

      let target = this.getOwnHalfPosition(
        state.position,
        direction,
        isKickingOff ? 1 : 9.5,
      );
      if (isKickingOff && player.id === takerId) {
        target = center;
      } else if (isKickingOff && player.id === receiverId) {
        target = {
          x: center.x + (direction === "LEFT_TO_RIGHT" ? -4 : 4),
          y: center.y,
        };
      }

      this.setRestartTarget(state, target);
    }
  }

  private positionPlayersForThrowIn(
    attackingTeam: Team,
    attackingState: MatchState["homeTeamState"],
    defendingTeam: Team,
    defendingState: MatchState["homeTeamState"],
    attackingDirection: PlayingDirection,
    defendingDirection: PlayingDirection,
    restart: SetPieceRestart,
  ): void {
    const takerId = restart.takerId ?? attackingTeam.tactics.setPieceTakerId;
    if (!restart.receiverIds?.length) {
      const nearestTeammates = attackingTeam.players
        .filter((player) => player.id !== takerId && player.position !== "GK")
        .map((player) => ({
          player,
          state: attackingState.playerStates[player.id],
        }))
        .filter(
          (entry): entry is { player: Player; state: PlayerMatchState } =>
            entry.state !== undefined,
        )
        .sort(
          (a, b) =>
            PitchService.getDistance(a.state.position, restart.position) -
            PitchService.getDistance(b.state.position, restart.position),
        );
      restart.receiverIds = nearestTeammates
        .slice(0, 2)
        .map(({ player }) => player.id);
    }
    const receiverIds = new Set(restart.receiverIds);

    attackingTeam.players.forEach((player, index) => {
      const state = attackingState.playerStates[player.id];
      if (!state) return;
      if (player.id === takerId) {
        this.setRestartTarget(state, restart.position);
      } else if (receiverIds.has(player.id)) {
        this.setRestartTarget(state, {
          x: restart.position.x,
          y: Math.max(2, Math.min(
            PITCH_DIMENSIONS.width - 2,
            restart.position.y + (index % 2 === 0 ? 5 : -5),
          )),
        });
      } else if (player.position === "GK") {
        this.setRestartTarget(
          state,
          this.getOwnGoalPosition(attackingDirection),
        );
      } else {
        this.setRestartTarget(state, state.position);
      }
    });

    const opponent = defendingTeam.players
      .filter((player) => player.position !== "GK")
      .map((player) => ({
        player,
        state: defendingState.playerStates[player.id],
      }))
      .filter(
        (entry): entry is { player: Player; state: PlayerMatchState } =>
          entry.state !== undefined,
      )
      .sort(
        (a, b) =>
          PitchService.getDistance(a.state.position, restart.position) -
          PitchService.getDistance(b.state.position, restart.position),
      );
    opponent.forEach(({ state }, index) => {
      if (index === 0) {
        const side = restart.position.y <= PITCH_DIMENSIONS.width / 2 ? 1 : -1;
        this.setRestartTarget(state, {
          x: restart.position.x,
          y: restart.position.y + side * 3,
        });
      } else {
        this.setRestartTarget(state, state.position);
      }
    });
    const defendingGoalkeeper = defendingTeam.players.find(
      (player) => player.position === "GK",
    );
    const defendingGoalkeeperState = defendingGoalkeeper
      ? defendingState.playerStates[defendingGoalkeeper.id]
      : undefined;
    if (defendingGoalkeeperState) {
      this.setRestartTarget(
        defendingGoalkeeperState,
        this.getOwnGoalPosition(defendingDirection),
      );
    }
  }

  private getOwnHalfPosition(
    position: Vector2D,
    direction: PlayingDirection,
    margin: number,
  ): Vector2D {
    const center = PITCH_DIMENSIONS.length / 2;
    return {
      x: direction === "LEFT_TO_RIGHT"
        ? Math.min(position.x, center - margin)
        : Math.max(position.x, center + margin),
      y: Math.max(0, Math.min(PITCH_DIMENSIONS.width, position.y)),
    };
  }

  private getOwnGoalPosition(direction: PlayingDirection): Vector2D {
    return {
      x: direction === "LEFT_TO_RIGHT" ? 5 : PITCH_DIMENSIONS.length - 5,
      y: PITCH_DIMENSIONS.width / 2,
    };
  }

  private setRestartTarget(
    state: PlayerMatchState,
    target: Vector2D,
  ): void {
    if (state.sentOff) return;
    state.targetPosition = PitchService.clampPosition(target);
    state.currentAction = "MOVING";
  }

  private isRestartSetupComplete(
    match: MatchState,
    restart: SetPieceRestart,
  ): boolean {
    const teamStates = [
      match.homeTeamState.playerStates,
      match.awayTeamState.playerStates,
    ];
    const tolerance = 1.5;
    return teamStates.every((states) =>
      Object.values(states).every(
        (state) =>
          state.sentOff ||
          (PitchService.getDistance(
              state.position,
              state.targetPosition ?? state.position,
            ) <= tolerance &&
            Math.hypot(state.velocity.x, state.velocity.y) <= 0.4),
      ),
    );
  }

  private selectThrowInTaker(
    team: Team,
    teamState: TeamMatchState,
  ): Player | undefined {
    const fullbacks = team.players.filter(
      (player) =>
        (player.position === "LB" || player.position === "RB") &&
        !teamState.playerStates[player.id]?.sentOff,
    );
    const fallback = team.players.find(
      (player) =>
        player.id === team.tactics.setPieceTakerId &&
        !teamState.playerStates[player.id]?.sentOff,
    );
    if (fullbacks.length === 0) return fallback;

    return fullbacks[Math.floor(this.random() * fullbacks.length)];
  }

  private resetBall(match: MatchState): void {
    match.ball.position = {
      x: PITCH_DIMENSIONS.length / 2,
      y: PITCH_DIMENSIONS.width / 2,
    };
    match.ball.velocity = { x: 0, y: 0 };
    match.ball.height = 0;
    match.ball.verticalVelocity = 0;
    match.ball.spin = 0;
    match.ball.possessionPlayerId = null;
    match.ball.possessionTeamId = null;
    match.ball.lastTouchTeamId = null;
    match.restart = null;
  }

  private updatePossessionFlags(match: MatchState): void {
    match.homeTeamState.hasPossession =
      match.ball.possessionTeamId === match.homeTeam.id;
    match.awayTeamState.hasPossession =
      match.ball.possessionTeamId === match.awayTeam.id;
  }
}