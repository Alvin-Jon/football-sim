import type { PlayerRole } from "../services/position-influence.service.js";

export type RatingRole = PlayerRole | "GOALKEEPER";

export interface PlayerRatingComponents {
  scoring: number;
  chanceCreation: number;
  passing: number;
  defending: number;
  duels: number;
  goalkeeping: number;
  teamResult: number;
}

export interface PlayerMatchRating {
  playerId: string;
  playerName: string;
  position: string;
  role: RatingRole;
  rating: number;
  impact: number;
  components: PlayerRatingComponents;
}
