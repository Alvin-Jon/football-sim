import type {
  Player,
  PlayerAttributes,
} from "../../modules/football-simulation/types/player.types.js";

export type PlayerClass = "LOW" | "NORMAL" | "HIGH" | "ELITE";
type PositionGroup = "GK" | "DEF" | "MID" | "ATT";

// Inclusive [min, max] for a player's main attributes.
const CLASS_RANGES: Record<PlayerClass, readonly [number, number]> = {
  LOW: [5, 9],
  NORMAL: [9, 13],
  HIGH: [13, 16],
  ELITE: [16, 20],
};

// Match these keys to your Player["position"] values.
const POSITION_GROUPS: Record<Player["position"], PositionGroup> = {
  GK: "GK",
  CB: "DEF", LB: "DEF", RB: "DEF", LAM: "DEF", RAM: "DEF",
  DM: "MID", CM: "MID", AM: "MID",
  LW: "ATT", RW: "ATT", ST: "ATT",
};

const KEY_ATTRIBUTES: Record<PositionGroup, readonly (keyof PlayerAttributes)[]> = {
  GK: ["reflexes", "handling", "oneOnOnes", "aerialAbility", "positioning"],
  DEF: ["tackling", "positioning", "anticipation", "strength", "heading", "jumping", "pace", "decisions"],
  MID: ["passing", "vision", "decisions", "ballControl", "composure", "stamina", "workRate", "teamwork"],
  ATT: ["shooting", "pace", "acceleration", "dribbling", "ballControl", "composure", "anticipation", "heading"],
};

const GK_ONLY: readonly (keyof PlayerAttributes)[] = [
  "reflexes", "handling", "oneOnOnes", "aerialAbility", "commandOfArea", "communication",
];

function randomBetween(min: number, max: number, random: () => number): number {
  return min + Math.min(max - min, Math.floor(random() * (max - min + 1)));
}

export function createAttributes(
  position: Player["position"],
  playerClass: PlayerClass,
  random: () => number,
): PlayerAttributes {
  const group = POSITION_GROUPS[position];
  if (group === undefined) {
    throw new Error(`No position group for position ${position}`);
  }

  // Non-key attributes: same 8-17 range you use now.
  const skill = () => randomBetween(8, 17, random);

  const attributes: PlayerAttributes = {
    pace: skill(),
    acceleration: skill(),
    stamina: skill(),
    strength: skill(),
    agility: skill(),
    jumping: skill(),
    condition: 100,
    fatigue: 0,
    matchFitness: 100,
    injuryProneness: skill(),
    passing: skill(),
    shooting: skill(),
    crossing: skill(),
    dribbling: skill(),
    ballControl: skill(),
    tackling: skill(),
    heading: skill(),
    workRate: skill(),
    setPiece: skill(),
    vision: skill(),
    decisions: skill(),
    positioning: skill(),
    anticipation: skill(),
    composure: skill(),
    aggression: skill(),
    teamwork: skill(),
    concentration: skill(),
    reflexes: skill(),
    handling: skill(),
    oneOnOnes: skill(),
    aerialAbility: skill(),
    commandOfArea: skill(),
    communication: skill(),
  };

  if (group !== "GK") {
    for (const key of GK_ONLY) attributes[key] = 0;
  }

  const [min, max] = CLASS_RANGES[playerClass];
  for (const key of KEY_ATTRIBUTES[group]) {
    attributes[key] = randomBetween(min, max, random);
  }

  return attributes;
}