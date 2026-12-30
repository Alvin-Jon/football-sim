import type { Player } from "./player.types.js";
import type { PlayerMatchState } from "./player-state.types.js";
import type { Vector2D, MatchPhase } from "./pitch.types.js";
import type { TacticalModifiers } from "./tactics.types.js";

export type DecisionAction =
  | "PASS"
  | "THROUGH_BALL"
  | "LONG_BALL"
  | "SHOOT"
  | "CLEAR"
  | "CROSS"
  | "DRIBBLE"
  | "HOLD_BALL"
  | "MOVE"
  | "SUPPORT"
  | "MAKE_RUN"
  | "PRESS"
  | "MARK"
  | "TRACK_BACK"
  | "INTERCEPT"
  | "TACKLE"
  | "HARD_TACKLE"
  | "BLOCK_SHOT"
  | "COVER_GOAL"
  | "GET_OPEN"
  | "STEP_UP";

export interface BallCall {
  callerId: string;
  carrierId: string;
  expiresAt: number;
}

export interface DecisionCandidate {
  action: DecisionAction;
  score: number;
  targetPosition?: Vector2D;
  targetPlayerId?: string;
  reasoning: string[];
}

export interface BlockOpportunity {
  point: Vector2D;  
  time: number;      
  margin: number;    
  chance: number;    
  shooterId: string;
}

export interface DecisionResult {
  playerId: string;
  action: DecisionAction;
  targetPosition?: Vector2D;
  targetPlayerId?: string;
  score: number;
  reasoning: string[];
  evaluatedAtTick: number;
}

export interface DecisionPlayer {
  player: Player;
  state: PlayerMatchState;
}

export interface DecisionContext {
  tick: number;
  phase: MatchPhase;

  attackingDirection: "LEFT_TO_RIGHT" | "RIGHT_TO_LEFT";

  ball: {
    position: Vector2D;
    possessionTeamId: string | null;
    possessionPlayerId: string | null;
  };

  player: DecisionPlayer;
  teammates: DecisionPlayer[];
  opponents: DecisionPlayer[];

  goalPosition: Vector2D;
  tactics: TacticalModifiers;
  holdBack?: boolean;

  blockOpportunity?: BlockOpportunity;
  tempoSpot?: Vector2D;
  ballCall?: BallCall;
  dictating?: boolean;
  stepUpTarget?: Vector2D;

  carry?: { distance: number }; // metres carried since he got the ball

  formation?: {
  shapePosition: Vector2D;
  roamRadius: number;
  ballRank: number;
};
}