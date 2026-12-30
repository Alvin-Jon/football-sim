import type { Team } from "./team.types.js";
import type { TeamMatchState } from "./team-state.types.js";
import type { Vector2D } from "./pitch.types.js";
import type { MatchStatistics } from "./statistics.types.js";
import type { PlayerMatchRating } from "./player-rating.types.js";
import type { Player } from "./player.types.js";

export type MatchStatus =
  | "NOT_STARTED"
  | "IN_PROGRESS"
  | "HALF_TIME"
  | "FINISHED";

export type PlayingDirection = "LEFT_TO_RIGHT" | "RIGHT_TO_LEFT";

export interface BallState {
  position: Vector2D;
  velocity: Vector2D;
  height: number;
  verticalVelocity: number;
  spin: number;
  possessionTeamId: string | null;
  possessionPlayerId: string | null;
  lastTouchTeamId?: string | null;
}

export interface SetPieceRestart {
  type:
    | "CORNER"
    | "THROW_IN"
    | "KICK_OFF"
    | "FREE_KICK"
    | "PENALTY";
  teamId: string;
  position: Vector2D;
  takerId?: string;
  receiverIds?: string[];
  indirect?: boolean;
}

export interface MatchClock {
  minute: number;
  second: number;
  elapsedSeconds: number;
  half: 1 | 2;
  halfElapsedSeconds: number;
  addedTimeSeconds: number;
  halfEndSeconds: number;
}

export type RefereePersonality =
  | "STRICT"
  | "BALANCED"
  | "LENIENT";

export interface RefereeInstance {
  id: string;
  personality: RefereePersonality;
}

export interface GoalMatchEvent {
  type: "GOAL";
  tick: number;
  minute: number;
  second: number;
  teamId: string;
  scorerId: string | null;
  assistPlayerId: string | null;
}

export interface SubstitutionMatchEvent {
  type: "SUBSTITUTION";
  tick: number;
  minute: number;
  second: number;
  teamId: string;
  playerOffId: string;
  playerOnId: string;
}

export interface FoulMatchEvent {
  type: "FOUL";
  tick: number;
  minute: number;
  second: number;
  offendingTeamId: string;
  fouledTeamId: string;
  foulerId: string;
  fouledPlayerId: string;
  position: Vector2D;
  restartType: "FREE_KICK" | "PENALTY";
  card: "YELLOW" | "RED" | null;
}

export interface CardMatchEvent {
  type: "CARD";
  tick: number;
  minute: number;
  second: number;
  teamId: string;
  playerId: string;
  card: "YELLOW" | "RED";
}

export interface OffsideMatchEvent {
  type: "OFFSIDE";
  tick: number;
  minute: number;
  second: number;
  teamId: string;
  playerId: string;
  defendingTeamId: string;
  position: Vector2D;
}

export type PenaltyOutcome =
  | "AWARDED"
  | "SCORED"
  | "SAVED"
  | "MISSED"
  | "BLOCKED"
  | "FAILED";

export interface PenaltyMatchEvent {
  type: "PENALTY";
  tick: number;
  minute: number;
  second: number;
  teamId: string;
  offendingTeamId: string;
  foulerId: string;
  fouledPlayerId: string;
  takerId: string | null;
  outcome: PenaltyOutcome;
}

export type MatchEvent =
  | GoalMatchEvent
  | SubstitutionMatchEvent
  | FoulMatchEvent
  | CardMatchEvent
  | OffsideMatchEvent
  | PenaltyMatchEvent;

export interface MatchState {
  id: string;

  homeTeam: Team;
  awayTeam: Team;
  playerRoster: Player[];

  homeTeamState: TeamMatchState;
  awayTeamState: TeamMatchState;

  homeDirection: PlayingDirection;
  awayDirection: PlayingDirection;

  status: MatchStatus;

  clock: MatchClock;
  referee: RefereeInstance;

  tick: number;

  ball: BallState;

  restart: SetPieceRestart | null;

  events: MatchEvent[];

  statistics: MatchStatistics;
  playerRatingSnapshots: Record<string, PlayerMatchRating>;
}