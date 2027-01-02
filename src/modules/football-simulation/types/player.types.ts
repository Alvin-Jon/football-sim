import type { PlayerTrait } from "./player-traits.types.js";

export type PlayerPosition =
  | "GK"
  | "CB"
  | "LB"
  | "RB"
  | "DM"
  | "LAM"
  | "RAM"
  | "CM"
  | "AM"
  | "LW"
  | "RW"
  | "ST";

export type PlayerPersonality =
  | "AGGRESSIVE"
  | "ADVENTUROUS"
  | "CAUTIOUS"
  | "NORMAL";


export interface PlayerAttributes {
  // Physical
  pace: number;
  acceleration: number;
  stamina: number;
  strength: number;
  agility: number;
  jumping: number; // Aerial reach and contest strength
  condition: number; // match-start stamina percentage (0-100)
  fatigue: number; // accumulated physical exhaustion (0-100)
  matchFitness: number; // 100
  injuryProneness: number; // new
  
  // Technical
  passing: number;
  longPassing?: number;
  shooting: number;
  crossing: number;
  dribbling: number;
  ballControl: number;
  tackling: number;
  heading: number; // Aerial contests and header execution
  workRate: number; // Defensive timing and recovery
  setPiece: number; //new
  

  // Mental
  vision: number;
  decisions: number;
  positioning: number;
  anticipation: number;
  composure: number;
  aggression: number;
  teamwork: number;
  concentration: number;
  //leadership: number; //leave out for now 

  // Goalkeeping attributes
  reflexes: number;
  handling: number;
  oneOnOnes: number;
  aerialAbility: number;
  commandOfArea: number;
  communication: number;

  
}

export interface Player {
  id: string;
  name: string;
  position: PlayerPosition;
  personality: PlayerPersonality;
  attributes: PlayerAttributes;
  traits: PlayerTrait[];
  secondaryPositions: PlayerPosition[];
  overall: number;
  potential: number;
  age: number;
  heightCm: number;
  preferredFoot: "LEFT" | "RIGHT";
  weakFoot: number; // 1-5
  club: string;
  nationality: string;
}