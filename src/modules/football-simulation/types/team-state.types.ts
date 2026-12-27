import type { PlayerMatchState } from "./player-state.types.js";

export type TeamMomentum = "low" | "normal" | "high";

export interface TeamMatchState {
  teamId: string;

  score: number;
  teamMomentum: TeamMomentum;

  playerStates: Record<string, PlayerMatchState>;

  hasPossession: boolean;
}