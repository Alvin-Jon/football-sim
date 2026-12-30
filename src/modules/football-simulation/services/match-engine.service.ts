import { PlayerMovementService } from "./player-movement.service.js";
import { PlayerStaminaService } from "./player-stamina.service.js";
import { MatchClockService } from "./match-clock.service.js";
import { MatchActionService } from "./match-action.service.js";
import { MatchStatisticsService } from "./match-statistics.service.js";
import { RefereeService } from "./referee.service.js";
import { PlayerTraitService } from "./player-traits.service.js";
import { PlayerConditioningService } from "./player-conditioning.service.js";

import type {
  MatchState,
  RefereeInstance,
} from "../types/match.types.js";

import type { Team } from "../types/team.types.js";

export class MatchEngineService {
  private readonly tickRate: number;
  private readonly matchActionService: MatchActionService;
  private readonly random: () => number;
  private readonly refereeService: RefereeService;

  constructor(
    tickRate = 20,
    random: () => number = Math.random,
    onPassCompleted?: (teamId: string) => void,
  ) {
    if (!Number.isFinite(tickRate) || tickRate <= 0) {
      throw new Error("Tick rate must be greater than zero");
    }

    this.tickRate = tickRate;
    this.random = random;
    this.refereeService = new RefereeService(random);
    this.matchActionService = new MatchActionService(random, onPassCompleted);
  }

  private randomAddedTime(): number {
    return (1 + Math.min(9, Math.floor(this.random() * 10))) * 60;
  }

  private getDeltaTime(): number {
    return 1 / this.tickRate;
  }

  start(
    match: MatchState,
    referee?: RefereeInstance,
  ): MatchState {
    if (match.status !== "NOT_STARTED") {
      throw new Error("Match has already started");
    }

    const addedTimeSeconds = this.randomAddedTime();

    return {
      ...match,
      status: "IN_PROGRESS",
      referee: referee
        ? { ...referee }
        : this.refereeService.create(match.id),
      clock: {
        ...match.clock,
        addedTimeSeconds,
        halfEndSeconds: 45 * 60 + addedTimeSeconds,
      },
    };
  }

  private updateTeam(
    team: Team,
    playerStates: MatchState["homeTeamState"]["playerStates"],
    deltaTime: number,
    ballCarrierId: string | null,
  ) {
    const updatedStates = { ...playerStates };

    for (const player of team.players) {
      const state = updatedStates[player.id];

      if (!state || state.sentOff) continue;

      let updatedState = PlayerMovementService.updateMovement(
        player,
        state,
        deltaTime,
        player.id === ballCarrierId,
      );

      updatedState = PlayerStaminaService.updateStamina(
        updatedState,
        deltaTime,
        player.attributes.stamina,
        PlayerTraitService.hasTrait(player.traits, "WORKHORSE") ? 1.15 : 1,
      );

      updatedStates[player.id] = updatedState;
    }

    return updatedStates;
  }

  finishFirstHalf(match: MatchState): MatchState {
    if (
      match.status !== "IN_PROGRESS" ||
      match.clock.half !== 1 ||
      match.clock.halfElapsedSeconds < match.clock.halfEndSeconds
    ) {
      throw new Error("Cannot finish the first half");
    }

    return {
      ...match,
      status: "HALF_TIME",
    };
  }

  startSecondHalf(match: MatchState): MatchState {
    if (match.status !== "HALF_TIME") {
      throw new Error("Match is not at half-time");
    }

    const recover = (
      states: MatchState["homeTeamState"]["playerStates"],
    ) =>
      Object.fromEntries(
        Object.entries(states).map(([id, state]) => [
          id,
          PlayerStaminaService.applyHalfTimeRecovery(state),
        ]),
      );

    return {
      ...match,
      status: "IN_PROGRESS",
      homeDirection: "RIGHT_TO_LEFT",
      awayDirection: "LEFT_TO_RIGHT",
      clock: MatchClockService.startSecondHalf(
        match.clock,
        this.randomAddedTime(),
      ),
      homeTeamState: {
        ...match.homeTeamState,
        playerStates: recover(match.homeTeamState.playerStates),
      },
      awayTeamState: {
        ...match.awayTeamState,
        playerStates: recover(match.awayTeamState.playerStates),
      },
    };
  }

  finishMatch(match: MatchState): MatchState {
    if (
      match.status !== "IN_PROGRESS" ||
      match.clock.half !== 2 ||
      match.clock.halfElapsedSeconds < match.clock.halfEndSeconds
    ) {
      throw new Error("Match is not at full time");
    }

    const finishedMatch: MatchState = {
      ...match,
      status: "FINISHED",
    };
    PlayerConditioningService.postMatchConditioning(
      finishedMatch.playerRoster,
      {
        ...finishedMatch.homeTeamState.playerStates,
        ...finishedMatch.awayTeamState.playerStates,
      },
      finishedMatch.statistics.players,
    );
    return finishedMatch;
  }

  tick(match: MatchState): MatchState {
    if (match.status !== "IN_PROGRESS") {
      throw new Error(
        "Cannot advance a match that is not in progress",
      );
    }

    const deltaTime = this.getDeltaTime();

    const homePlayerStates = this.updateTeam(
      match.homeTeam,
      match.homeTeamState.playerStates,
      deltaTime,
      match.ball.possessionPlayerId,
    );

    const awayPlayerStates = this.updateTeam(
      match.awayTeam,
      match.awayTeamState.playerStates,
      deltaTime,
      match.ball.possessionPlayerId,
    );

    const clock = MatchClockService.update(
      match.clock,
      deltaTime,
    );

    const updatedMatch: MatchState = {
      ...match,

      tick: match.tick + 1,

      clock,
      ball: {
        ...match.ball,
        position: { ...match.ball.position },
        velocity: { ...match.ball.velocity },
      },

      homeTeamState: {
        ...match.homeTeamState,
        playerStates: homePlayerStates,
      },

      awayTeamState: {
        ...match.awayTeamState,
        playerStates: awayPlayerStates,
      },
    };

    MatchStatisticsService.recordPossession(
      updatedMatch,
      deltaTime,
    );
    MatchStatisticsService.recordMinutesPlayed(updatedMatch, deltaTime);
    return this.updateTeamMomentum(
      this.matchActionService.update(updatedMatch, deltaTime),
    );
  }

  private updateTeamMomentum(match: MatchState): MatchState {
    const update = (
      teamState: MatchState["homeTeamState"],
      opponentState: MatchState["awayTeamState"],
    ) => {
      const scoreDifference = teamState.score - opponentState.score;
      const teamMomentum: typeof teamState.teamMomentum =
        scoreDifference >= 3
          ? "low"
          : teamState.teamMomentum === "low"
            ? "normal"
            : teamState.teamMomentum;

      return teamMomentum === teamState.teamMomentum
        ? teamState
        : { ...teamState, teamMomentum };
    };

    return {
      ...match,
      homeTeamState: update(match.homeTeamState, match.awayTeamState),
      awayTeamState: update(match.awayTeamState, match.homeTeamState),
    };
  }
}