import type {
  DecisionAction,
  DecisionCandidate,
  DecisionContext,
  DecisionResult,
} from "../types/decision.types.js";
import { DecisionEvaluationService } from "./decision-evaluation.service.js";
import { DecisionPositionService } from "./decision-position.service.js";
import { PassingEvaluationService } from "./passing-evaluation.service.js";
import { PitchService } from "./pitch.service.js";
import { MovementEvaluationService } from "./movement-evaluation.service.js";
import { PositioningService } from "./positioning.service.js";
import { DefensiveEvaluationService } from "./defensive-evaluation.service.js";
import { DecisionPersistenceService } from "./decision-persistence.service.js";
import { DribbleEvaluationService } from "./dribble-evaluation.service.js";
import { ShootingEvaluationService } from "./shooting-evaluation.service.js";
import { PositionInfluenceService } from "./position-influence.service.js";
import { CrossEvaluationService } from "./cross-evaluation.service.js";
import { CrossingService } from "./crossing.service.js";
import type { FormationSlot } from "../types/formation.types.js";
import type { FormationFluidity } from "../types/formation.types.js";
import { TacticsService } from "./tactics.service.js";
import { PITCH_DIMENSIONS } from "../constants/pitch.constants.js";
import { GoalCoverService } from "./goal-cover.service.js";
import { OffsideService } from "./offside.service.js";
import { ClearanceEvaluationService } from "./clearance-evaluation.service.js";
import { DictateTempoService } from "./dictate-tempo.service.js";
import { CreatorTraitService } from "./creator-trait.service.js";
import { DeepLongBallService } from "./deepLongBall.service.js";
import { PlayerTraitService } from "./player-traits.service.js";


export class DecisionEngineService {
  private static readonly TEMPO_SCALE = 0.6;
  private static readonly SUPPORT_COUNT = 3;

  private static readonly SHAPE_BONUS = 30;

  private static readonly SHAPE_PENALTY_PER_METRE = 3;
  private readonly positionInfluenceService = new PositionInfluenceService();
  private readonly positionService = new DecisionPositionService();
  private readonly evaluationService = new DecisionEvaluationService();
  private readonly pitchService = new PitchService();
  private readonly passingEvaluationService = new PassingEvaluationService();
  private readonly movementEvaluationService = new MovementEvaluationService();
  private readonly defensiveEvaluationService = new DefensiveEvaluationService();
  private readonly persistenceService = new DecisionPersistenceService();
  private readonly dribbleEvaluationService = new DribbleEvaluationService();
  private readonly shootingEvaluationService = new ShootingEvaluationService();
  private readonly crossEvaluationService = new CrossEvaluationService();
  private readonly clearanceEvaluationService = new ClearanceEvaluationService();

  private generateOnBallActions(
    context: DecisionContext,
  ): DecisionCandidate[] {
    const candidates: DecisionCandidate[] = [];

    const playerPosition = context.player.state.position;

    const goalPosition = context.goalPosition;

    const distanceToGoal = PitchService.getDistance(
      playerPosition,
      goalPosition,
    );

    const ownGoalX = PITCH_DIMENSIONS.length - goalPosition.x;
    const distanceToOwnGoal = PitchService.getDistance(playerPosition, {
      x: ownGoalX,
      y: PITCH_DIMENSIONS.width / 2,
    });

    if (distanceToOwnGoal < PITCH_DIMENSIONS.length * 0.3) {
      candidates.push({
        action: "CLEAR",
        score: 0,
        reasoning: ["Remove the danger"],
      });
    }

    // Shooting
    candidates.push({
      action: "SHOOT",
      score: 0,
      reasoning: ["Player has possession"],
    });

    // Dribbling: straight ahead, or diagonally towards space on either side.
    const attackSign = this.positionService.getAttackSign(
      context.attackingDirection,
    );

    for (const degrees of [-60, -40, -20, 0, 20, 40, 60]) {
      const radians = (degrees * Math.PI) / 180;

      candidates.push({
        action: "DRIBBLE",
        score: 0,
        targetPosition: PitchService.clampPosition({
          x: playerPosition.x + attackSign * 9 * Math.cos(radians),
          y: playerPosition.y + 9 * Math.sin(radians),
        }),
        reasoning: [
          degrees === 0
            ? "Run at goal with the ball"
            : `Carry the ball ${degrees} degrees off the straight line`,
        ],
      });
    }

    // Generate arrival zones; the evaluator decides which ones have support.
    const isWide =
      Math.abs(playerPosition.y - PITCH_DIMENSIONS.width / 2) > 18;

    if (isWide && distanceToGoal < 40) {
      for (const zone of CrossingService.getZones(playerPosition, goalPosition)) {
        candidates.push({
          action: "CROSS",
          score: 0,
          targetPosition: zone.point,
          reasoning: [`Cross to the ${zone.name}`],
        });
      }
    }

    // Passing options
    const perceivedOpponents = OffsideService.perceivedBy(
      context.player,
      context.opponents,
    );
    for (const teammate of context.teammates) {
      if (teammate.player.id === context.player.player.id) {
        continue;
      }

      const teammatePosition = teammate.state.position;
      if (
        OffsideService.isOffsidePosition(
          teammatePosition,
          context.ball.position,
          context.attackingDirection,
          perceivedOpponents,
          OffsideService.passerTolerance(context.player),
        )
      ) {
        continue;
      }

      const distance = PitchService.getDistance(
        playerPosition,
        teammatePosition,
      );

      const forwardDistance =
        this.positionService.getForwardDistance(
          playerPosition,
          teammatePosition,
          context.attackingDirection,
        );

      const isAhead = forwardDistance > 5;

      // Long-distance passing
      if (distance > 35) {
        candidates.push({
          action: "LONG_BALL",
          score: 0,
          targetPlayerId: teammate.player.id,
          targetPosition: teammatePosition,
          reasoning: ["Long-distance passing option"],
        });

        continue;
      }

      // Normal passing
      candidates.push({
        action: "PASS",
        score: 0,
        targetPlayerId: teammate.player.id,
        targetPosition: teammatePosition,
        reasoning: ["Available teammate"],
      });

      // Through ball
      if (isAhead) {
        candidates.push({
          action: "THROUGH_BALL",
          score: 0,
          targetPlayerId: teammate.player.id,
          targetPosition: teammatePosition,
          reasoning: ["Teammate is ahead of the ball"],
        });
      }
    }

    // Retain possession
    candidates.push({
      action: "HOLD_BALL",
      score: 0,
      reasoning: ["Retain possession"],
    });

    return candidates;
  }

  private generateOffBallActions(
    context: DecisionContext,
  ): DecisionCandidate[] {
    if (context.blockOpportunity) {
        return [{
          action: "BLOCK_SHOT",
          score: 0,
          targetPosition: context.blockOpportunity.point,
          reasoning: ["Get in the way of the shot"],
        }];
      }

    if (context.stepUpTarget) {
      return [{
        action: "STEP_UP",
        score: 0,
        targetPosition: context.stepUpTarget,
        reasoning: ["Spring the offside trap"],
      }];
    }

    if (context.tempoSpot) {
      return [{
        action: "GET_OPEN",
        score: 0,
        targetPosition: context.tempoSpot,
        reasoning: ["Find an angle to dictate play"],
      }];
    }
    
    let candidates: DecisionCandidate[] = [];

    const formation = context.formation;
    const playerPosition = context.player.state.position;
    const sign = context.attackingDirection === "LEFT_TO_RIGHT" ? 1 : -1;
    const tooFarUp =
      formation !== undefined &&
      ["CB", "LB", "RB", "DM"].includes(context.player.player.position) &&
      (context.ball.position.x - formation.shapePosition.x) * sign > 12;

    // Only the players closest to the ball may chase it.
    const isChaser = !formation || TacticsService.isChaser(formation.ballRank, context.tactics);

    const nearestOpponent = this.findNearestOpponent(
      playerPosition,
      context,
    );

    const ballCarrier = context.opponents.find(
      (opponent) => opponent.player.id === context.ball.possessionPlayerId,
    );
    const workhorse = PlayerTraitService.hasTrait(
      context.player.player.traits,
      "WORKHORSE",
    );

    const defensiveTarget = ballCarrier ?? nearestOpponent;

    if (context.phase === "DEFENDING") {
      const carrierDistance = defensiveTarget
        ? PitchService.getDistance(
            playerPosition,
            defensiveTarget.state.position,
          )
        : Infinity;
      const chaseRange =
        context.player.player.position === "CB" ? 10 : 25;

      // Designated chasers and anyone close to the carrier ENGAGE the ball.
      // Engaged players only press or tackle: holding shape or marking must
      // never outscore a tackle for a player standing next to the carrier.
      const inZone = TacticsService.isInPressZone(context);
      if (defensiveTarget !== undefined &&
      (
        (inZone &&
          ((isChaser && carrierDistance <= chaseRange) ||
            carrierDistance <= (workhorse ? 10 : 6))) ||
        carrierDistance <=
          TacticsService.CLOSE_PRESS_DISTANCE + (workhorse ? 3 : 0)
      )
      ) {
        // Near our goal, close down from the goal side of the carrier.
          const ownGoal = {
            x: PITCH_DIMENSIONS.length - context.goalPosition.x,
            y: PITCH_DIMENSIONS.width / 2,
          };
          const { position, velocity } = defensiveTarget.state;
          const carrierPos = {
            x: position.x + velocity.x * 0.4,
            y: position.y + velocity.y * 0.4,
          };
          const toGoal = PitchService.getDistance(carrierPos, ownGoal);
          const pressTarget =
            ballCarrier && toGoal > 1.5 && toGoal < 30
              ? {
                  x: carrierPos.x + ((ownGoal.x - carrierPos.x) / toGoal) * 1.2,
                  y: carrierPos.y + ((ownGoal.y - carrierPos.y) / toGoal) * 1.2,
                }
              : carrierPos;
        candidates.push({
          action: "PRESS",
          score: 0,
          targetPosition: pressTarget,
          targetPlayerId: defensiveTarget.player.id,
          reasoning: ["Apply pressure to the opposition"],
        });

        if (ballCarrier && carrierDistance <= 3) {
          candidates.push({
            action: "TACKLE",
            score: 0,
            targetPosition: ballCarrier.state.position,
            targetPlayerId: ballCarrier.player.id,
            reasoning: ["Attempt a normal tackle"],
          });

          candidates.push({
            action: "HARD_TACKLE",
            score: 0,
            targetPosition: ballCarrier.state.position,
            targetPlayerId: ballCarrier.player.id,
            reasoning: ["Attempt an aggressive tackle"],
          });
        }
      } else {
        // Zonal marking: the nearest opponent who is NOT the ball carrier,
        // and only if they are inside this player's zone.
        let markTarget: DecisionContext["opponents"][number] | undefined;
        let markDistance = Infinity;

        if (ballCarrier) {
        const from = ballCarrier.state.position;
        const ownGoal = {
          x: PITCH_DIMENSIONS.length - context.goalPosition.x,
          y: PITCH_DIMENSIONS.width / 2,
        };
        const gap = PitchService.getDistance(from, ownGoal);

        if (gap > 3 && gap < 25) {
          const step = Math.min(4, gap / 2);
          const point = {
            x: from.x + ((ownGoal.x - from.x) / gap) * step,
            y: from.y + ((ownGoal.y - from.y) / gap) * step,
          };
          const mine = PitchService.getDistance(playerPosition, point);
          const closer = context.teammates.filter(
            (t) =>
              t.player.position !== "GK" &&
              PitchService.getDistance(t.state.position, point) < mine,
          ).length;

          if (mine < 15 && closer < 2) {
            return [{
              action: "COVER_GOAL",
              score: 0,
              targetPosition: point,
              reasoning: ["Get into the shooting lane"],
            }];
          }
        }
      }
        const cover = GoalCoverService.getAssignment(context);

        if (cover) {
          return [{
            action: "COVER_GOAL",
            score: 0,
            targetPosition: cover.point,
            reasoning: [`Cover the goal (${cover.role})`],
          }];
        };

        for (const opponent of context.opponents) {
          if (opponent.player.id === ballCarrier?.player.id) continue;

          const distance = PitchService.getDistance(
            playerPosition,
            opponent.state.position,
          );

          if (distance < markDistance) {
            markDistance = distance;
            markTarget = opponent;
          }
        }

        if (
          markTarget &&
          (!formation ||
            PitchService.getDistance(
              markTarget.state.position,
              formation.shapePosition,
            ) <= formation.roamRadius)
        ) {
          const goal = {
              x: PITCH_DIMENSIONS.length - context.goalPosition.x,
              y: PITCH_DIMENSIONS.width / 2,
            };
            const mark = markTarget.state.position;
            const gap = PitchService.getDistance(mark, goal);
            const markPosition =
              gap > 2 && gap < 35
                ? {
                    x: mark.x + ((goal.x - mark.x) / gap) * 1.5,
                    y: mark.y + ((goal.y - mark.y) / gap) * 1.5,
                  }
                : mark;
          candidates.push({
            action: "MARK",
            score: 0,
            targetPosition: markPosition,
            targetPlayerId: markTarget.player.id,
            reasoning: ["Opponent available to mark"],
          });
        }

        // Recover to the defensive shape (NOT to the ball).
        candidates.push({
          action: "TRACK_BACK",
          score: 0,
          targetPosition: formation?.shapePosition ?? context.ball.position,
          reasoning: ["Recover to defensive shape"],
        });
      }
    } else if (context.phase === "ATTACKING") {
      candidates = this.movementEvaluationService.generateCandidates(context);

      if (formation) {
        // Only the players nearest the ball offer close support.
        if (formation.ballRank > DecisionEngineService.SUPPORT_COUNT) {
          candidates = candidates.filter(
            (candidate) => candidate.action !== "SUPPORT",
          );
        }

        candidates.push({
          action: "MOVE",
          score: 0,
          targetPosition: OffsideService.clampTargetOnside(
            formation.shapePosition,
            context.ball.position,
            context.attackingDirection,
            OffsideService.perceivedBy(context.player, context.opponents),
            OffsideService.runMargin(context.player, context.tick),
          ),
          reasoning: ["Hold attacking shape"],
        });
      }
    } else if (isChaser && !tooFarUp) {
      // Loose ball: only the nearest players go for it.
      candidates.push({
        action: "MOVE",
        score: 0,
        targetPosition: context.ball.position,
        reasoning: ["Move towards the developing play"],
      });

      candidates.push({
        action: "SUPPORT",
        score: 0,
        targetPosition: context.ball.position,
        reasoning: ["Provide support during transition"],
      });

      candidates.push({
        action: "INTERCEPT",
        score: 0,
        targetPosition: context.ball.position,
        reasoning: ["Attempt to win the loose ball"],
      });
    } else if (context.holdBack) {
      const ownGoal = {
        x: PITCH_DIMENSIONS.length - context.goalPosition.x,
        y: PITCH_DIMENSIONS.width / 2,
      };
      const opponent = nearestOpponent;
      if (
        opponent &&
        (!formation ||
          PitchService.getDistance(
            opponent.state.position,
            formation.shapePosition,
          ) <= formation.roamRadius)
      ) {
        const from = opponent.state.position;
        const gap = PitchService.getDistance(from, ownGoal) || 1;
        candidates.push({
          action: "MARK",
          score: 0,
          targetPosition: {
            x: from.x + ((ownGoal.x - from.x) / gap) * 1.5,
            y: from.y + ((ownGoal.y - from.y) / gap) * 1.5,
          },
          targetPlayerId: opponent.player.id,
          reasoning: ["Stay with a man while the ball is loose"],
        });
      }
      candidates.push({
        action: "TRACK_BACK",
        score: 0,
        targetPosition: formation?.shapePosition ?? context.ball.position,
        reasoning: ["Hold the defensive shape until we win it"],
      });
    } else {
      candidates.push({
        action: "MOVE",
        score: 0,
        targetPosition: formation?.shapePosition ?? context.ball.position,
        reasoning: ["Hold shape while others contest the ball"],
      });
    }

    return candidates;
  }

  // A carrier who is not under pressure has no need to give the ball away,
  // so passing is discounted unless a defender is close. This lets carrying
  // the ball compete with passing; under pressure, passes are unchanged.
  private evaluateTempoBias(
    context: DecisionContext,
    candidate: DecisionCandidate,
  ): number {
    if (
      candidate.action !== "PASS" &&
      candidate.action !== "THROUGH_BALL" &&
      candidate.action !== "LONG_BALL"
    ) {
      return 0;
    }

    let nearest = Infinity;

    for (const opponent of context.opponents) {
      nearest = Math.min(
        nearest,
        PitchService.getDistance(
          context.player.state.position,
          opponent.state.position,
        ),
      );
    }

    const scale = DecisionEngineService.TEMPO_SCALE;
    if (nearest >= 6) return -32 * scale;
    if (nearest >= 4) return -20 * scale;
    if (nearest >= 2.5) return -8 * scale;

    return 0;
  }

  // Rewards targets near the player's shape position and penalises targets
  // outside their roam radius, so the formation is respected.
  private evaluateShapeAdherence(
    context: DecisionContext,
    candidate: DecisionCandidate,
  ): number {
    const formation = context.formation;

    if (!formation || !candidate.targetPosition) return 0;

    const constrained: DecisionAction[] = [
      "MOVE",
      "SUPPORT",
      "MAKE_RUN",
      "MARK",
      "TRACK_BACK",
    ];

    if (!constrained.includes(candidate.action)) return 0;
    const isChaser = TacticsService.isChaser(formation.ballRank, context.tactics);

    // Chasers may abandon their position to win a loose ball.
    if (isChaser && context.phase === "TRANSITION") return 0;

    const roam = formation.roamRadius * (isChaser ? 1.6 : 1);

    const distance = PitchService.getDistance(
      candidate.targetPosition,
      formation.shapePosition,
    );

    const sigma = roam * 0.6;

    // Marking is about the opponent, not the shape: only penalise it when it
    // drags the player out of position, never reward it.
    let score =
      candidate.action === "MARK" || candidate.action === "TRACK_BACK"
        ? 0
        : DecisionEngineService.SHAPE_BONUS *
          Math.exp(-0.5 * (distance / sigma) ** 2);

    if (distance > roam) {
      score -=
        (distance - roam) *
        DecisionEngineService.SHAPE_PENALTY_PER_METRE;
    }

    return score;
  }

  private findNearestOpponent(
    position: { x: number; y: number },
    context: DecisionContext,
  ) {
    let nearestOpponent:
      | DecisionContext["opponents"][number]
      | undefined;

    let shortestDistance = Infinity;

    for (const opponent of context.opponents) {
      const distance = PitchService.getDistance(
        position,
        opponent.state.position,
      );

      if (distance < shortestDistance) {
        shortestDistance = distance;
        nearestOpponent = opponent;
      }
    }

    return nearestOpponent;
  }

  private calculateDecision(context: DecisionContext): DecisionResult {
    const hasBall =
      context.ball.possessionPlayerId ===
      context.player.player.id;

    const candidates = hasBall
      ? this.generateOnBallActions(context)
      : this.generateOffBallActions(context);

    const evaluatedCandidates = candidates.map(
      (candidate) => {
        const baseScore =
          DecisionEvaluationService.evaluate(
            context,
            candidate,
          );

        const passingScore =
          this.passingEvaluationService.evaluate(
            context,
            candidate,
          );

        const movementScore =
          this.movementEvaluationService.evaluate(
            context,
            candidate,
          );

        const defensiveScore =
          this.defensiveEvaluationService.evaluate(
            context,
            candidate,
          );

        const shapeScore = this.evaluateShapeAdherence(
          context,
          candidate,
        );

        const dribbleScore = this.dribbleEvaluationService.evaluate(
          context,
          candidate,
        );

        const creatorBonus = CreatorTraitService.getBonus(context, candidate);
        const deepBonus = DeepLongBallService.getBonus(context, candidate);
        const turnBonus =
          candidate.action === "LONG_BALL" && deepBonus !== 0
            ? 0
            : DictateTempoService.getTurnBonus(context, candidate);
        const tempoBias = deepBonus > 0 || creatorBonus > 0
          ? 0
          : this.evaluateTempoBias(context, candidate);

        const shootScore = this.shootingEvaluationService.evaluate(
          context,
          candidate,
        );

        const positionScore = this.positionInfluenceService.evaluate(
            context,
            candidate,
          );

        const crossScore = this.crossEvaluationService.evaluate(
          context,
          candidate,
        );

        const clearanceScore = this.clearanceEvaluationService.evaluate(
          context,
          candidate,
        );

        return {
          ...candidate,
          score:
            baseScore +
            passingScore +
            movementScore +
            defensiveScore +
            shapeScore +
            dribbleScore +
            tempoBias +
            shootScore +
            positionScore +
            crossScore +
            clearanceScore +
            creatorBonus +
            deepBonus +
            DictateTempoService.getPassBonus(
              context,
              context.ballCall,
              candidate,
            ) +
            turnBonus,
        };
      },
    );

    evaluatedCandidates.sort(
      (a, b) => b.score - a.score,
    );

    const selected = evaluatedCandidates[0];

    if (!selected) {
      throw new Error(
        `No decision candidates available for player ${context.player.player.id} at tick ${context.tick}`,
      );
    }

    return {
      playerId: context.player.player.id,
      action: selected.action,

      ...(selected.targetPosition !== undefined && {
        targetPosition: selected.targetPosition,
      }),

      ...(selected.targetPlayerId !== undefined && {
        targetPlayerId: selected.targetPlayerId,
      }),

      score: selected.score,
      reasoning: selected.reasoning,
      evaluatedAtTick: context.tick,
    };
  }

  decide(context: DecisionContext): DecisionResult {
    return this.persistenceService.getDecision(
      context,
      () => this.calculateDecision(context),
    );
  }

  // Explicitly invalidate a player's current decision.
  invalidateDecision(playerId: string): void {
    this.persistenceService.invalidate(playerId);
  }

  clearDecisions(): void {
    this.persistenceService.clear();
  }

  evaluatePosition(
    position: { x: number; y: number },
    slot: FormationSlot,
    phase: "ATTACKING" | "DEFENDING",
    fluidity: FormationFluidity,
  ): number {
    return PositioningService.getPositioningPreference(
      position,
      slot,
      phase,
      fluidity,
    );
  }
}