/**
 * Usage: npx tsx import-players.ts <input.csv> [output.json] [minOverall]
 * Needs: npm i csv-parse && npm i -D tsx @types/node
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parse } from "csv-parse/sync";
import type { Player, PlayerAttributes, PlayerPersonality, PlayerPosition } from "../../modules/football-simulation/index.js";
import type { PlayerTrait } from "../../modules/football-simulation/index.js";

type Row = Record<string, string>;

/** Extra CSV data your Player type doesn't hold yet. Safe to use anywhere a Player is expected. */
export interface ImportedPlayer extends Player {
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

const POSITIONS: Record<string, PlayerPosition> = {
  GK: "GK", CB: "CB", LB: "LB", RB: "RB", CDM: "DM", CM: "CM", CAM: "AM",
  LM: "LAM", RM: "RAM", LW: "LW", RW: "RW", ST: "ST",
};

// FC26 PlayStyle -> your trait. PlayStyles without a sensible match are ignored.
const PLAYSTYLES: Record<string, PlayerTrait> = {
  "Long Ball Pass": "TRIES_LONG_BALLS",
  "Pinged Pass": "LIKES_TO_SWITCH_BALL",
  "Tiki Taka": "PLAYS_SIMPLE_PASSES",
  "Incisive Pass": "TRIES_RISKY_PASSES",
  "Inventive": "TRIES_RISKY_PASSES",
  "Power Shot": "SHOOTS_WITH_POWER",
  "Finesse Shot": "PLACES_SHOTS",
  "Low Driven Shot": "PLACES_SHOTS",
  "Rapid": "RUNS_WITH_BALL",
  "Trickster": "TRICKSTER",
  "Whipped Pass": "EARLY_CROSSER",
  "Slide Tackle": "DIVES_INTO_TACKLES",
  "Bruiser": "STOPPER",
};

/** Numeric cell, failing loudly if a column is missing or blank. */
function num(row: Row, key: string): number {
  const raw = row[key];
  const n = Number(raw);
  if (raw === undefined || raw === "" || Number.isNaN(n)) {
    throw new Error(`Player ${row.player_id}: bad value in "${key}": ${raw}`);
  }
  return n;
}

const clamp = (n: number) => Math.max(1, Math.min(99, Math.round(n)));
/** Weighted average: mix([80, 2], [60, 1]) */
const mix = (...parts: [number, number][]) =>
  clamp(parts.reduce((s, [v, w]) => s + v * w, 0) / parts.reduce((s, [, w]) => s + w, 0));

function attributes(r: Row, position: PlayerPosition): PlayerAttributes {
  const n = (k: string) => num(r, k);
  const isGK = position === "GK";
  const isDefender = ["CB", "LB", "RB", "DM"].includes(position);

  const composure = n("mentality_composure");
  const reactions = n("movement_reactions");
  const vision = n("mentality_vision");
  const stamina = n("power_stamina");
  const aggression = n("mentality_aggression");
  const interceptions = n("mentality_interceptions");
  const marking = n("defending_marking_awareness");
  const jumping = n("power_jumping");
  const gkPos = n("goalkeeping_positioning");
  const age = n("age");
  // 160cm -> 30, 200cm -> 94
  const heightScore = clamp(30 + (n("height_cm") - 160) * 1.6);

  return {
    pace: n("movement_sprint_speed"),
    acceleration: n("movement_acceleration"),
    stamina,
    strength: n("power_strength"),
    agility: n("movement_agility"),
    jumping,

    // Not in the dataset: these are starting values for your game to change
    condition: 100,
    fatigue: 0,
    matchFitness: 100,
    injuryProneness: clamp(20 + Math.max(0, age - 28) * 4 + (70 - stamina) * 0.3),

    passing: n("attacking_short_passing"),
    longPassing: n("skill_long_passing"),
    shooting: mix([n("attacking_finishing"), 4], [n("power_shot_power"), 2], [n("power_long_shots"), 2], [n("attacking_volleys"), 1]),
    crossing: n("attacking_crossing"),
    dribbling: n("skill_dribbling"),
    ballControl: n("skill_ball_control"),
    tackling: mix([n("defending_standing_tackle"), 2], [n("defending_sliding_tackle"), 1]),
    heading: n("attacking_heading_accuracy"),
    workRate: mix([stamina, 2], [aggression, 1], [interceptions, 1]),
    setPiece: mix([n("skill_fk_accuracy"), 2], [n("mentality_penalties"), 1], [n("skill_curve"), 1]),

    vision,
    decisions: mix([reactions, 2], [composure, 1], [vision, 1]),
    positioning: isGK ? gkPos : isDefender ? marking : n("mentality_positioning"),
    anticipation: mix([reactions, 2], [isGK ? gkPos : interceptions, 1]),
    composure,
    aggression,
    teamwork: mix([n("attacking_short_passing"), 1], [vision, 1], [stamina, 1]),
    concentration: mix([composure, 1], [reactions, 1], [isDefender ? marking : composure, 1]),

    reflexes: n("goalkeeping_reflexes"),
    handling: n("goalkeeping_handling"),
    oneOnOnes: mix([n("goalkeeping_reflexes"), 2], [gkPos, 2], [n("goalkeeping_diving"), 1]),
    aerialAbility: isGK ? mix([n("goalkeeping_handling"), 2], [jumping, 1], [heightScore, 2]) : n("goalkeeping_handling"),
    commandOfArea: isGK ? mix([gkPos, 2], [composure, 1], [heightScore, 1]) : gkPos,
    communication: isGK ? mix([gkPos, 2], [composure, 1], [clamp(age * 2.5), 1]) : n("goalkeeping_positioning"),
  };
}

/** Scales player skills to 1-20 while keeping condition and fitness as percentages. */
function toTwenty(a: PlayerAttributes): PlayerAttributes {
  const scaled = { ...a };
  for (const key of Object.keys(scaled) as (keyof PlayerAttributes)[]) {
    if (key === "condition" || key === "fatigue" || key === "matchFitness") continue;
    const value = a[key];
    if (value !== undefined) {
      scaled[key] = Math.max(1, Math.min(20, Math.round(1 + ((value - 1) * 19) / 98)));
    }
  }
  return scaled;
}

/** A player may keep at most this many of the shot-boosting traits. */
const MAX_SHOOTING_TRAITS = 2;

/** Shot-boosting traits, each with the stat that shows how well it suits a player. */
const SHOOTING_TRAITS: [PlayerTrait, string][] = [
  ["SHOOTS_FROM_DISTANCE", "power_long_shots"],
  ["PLACES_SHOTS", "attacking_finishing"],
  ["SHOOTS_WITH_POWER", "power_shot_power"],
];

/** Drops the shooting traits that suit the player least, down to the limit. */
function limitShooting(r: Row, found: Set<PlayerTrait>): PlayerTrait[] {
  SHOOTING_TRAITS.filter(([trait]) => found.has(trait))
    .sort((a, b) => num(r, b[1]) - num(r, a[1]))
    .slice(MAX_SHOOTING_TRAITS)
    .forEach(([trait]) => found.delete(trait));
  return [...found];
}

function traits(r: Row, position: PlayerPosition, a: PlayerAttributes): PlayerTrait[] {
  const found = new Set<PlayerTrait>();
  for (const style of (r.player_traits ?? "").split(",")) {
    const trait = PLAYSTYLES[style.replace("+", "").trim()];
    if (trait) found.add(trait);
  }
  if (num(r, "weak_foot") <= 2) found.add("AVOIDS_USING_WEAK_FOOT");
  if (position === "GK") {
    // Outfield playstyles other than passing make no sense for keepers
    return [...found].filter((t) => t === "TRIES_LONG_BALLS" || t === "AVOIDS_USING_WEAK_FOOT");
  }

  // The rest are inferred from stats. Tune these thresholds to taste.
  const add = (t: PlayerTrait, when: boolean) => when && found.add(t);
  const left = r.preferred_foot === "Left";
  const inverted = (["LW", "LAM"].includes(position) && !left) || (["RW", "RAM"].includes(position) && left);

  add("SHOOTS_FROM_DISTANCE", num(r, "power_long_shots") >= 80);
  add("LIKES_TO_ROUND_KEEPER", position === "ST" && a.dribbling >= 82 && a.pace >= 82);
  add("GETS_INTO_OPPOSITION_AREA", ["ST", "AM", "CM"].includes(position) && num(r, "mentality_positioning") >= 82);
  add("LIKES_TO_MOVE_INTO_CHANNELS", position === "ST" && a.pace >= 82 && a.stamina >= 75);
  add("COMES_DEEP_TO_GET_BALL", ["ST", "AM"].includes(position) && a.passing >= 80 && a.vision >= 80);
  add("MAKES_LATE_RUNS", ["CM", "DM"].includes(position) && num(r, "mentality_positioning") >= 78 && a.stamina >= 80);
  add("LIKES_TO_CUT_INSIDE", inverted && a.dribbling >= 75);
  add("STAYS_BACK_AT_ALL_TIMES", position === "CB" && a.pace < 60);
  add("MARKS_TIGHTLY", ["CB", "LB", "RB", "DM"].includes(position) && num(r, "defending_marking_awareness") >= 82);

  const shortPass = num(r, "attacking_short_passing");
  add("CREATOR", ["CM", "AM", "LAM", "RAM", "LW", "RW"].includes(position) && a.vision >= 84 && shortPass >= 82);
  add("DICTATES_TEMPO", ["DM", "CM"].includes(position) && shortPass >= 84 && a.composure >= 82 && a.vision >= 80);
  add("LIKES_TO_PLAY_DEEP", ["DM", "CM"].includes(position) && num(r, "skill_long_passing") >= 78 && num(r, "mentality_positioning") <= 70);
  add("WORKHORSE", a.stamina >= 85 && a.workRate >= 80);
  add("OFFSIDE_TRAPPER", position === "CB" && num(r, "defending_marking_awareness") >= 82 && num(r, "movement_reactions") >= 80);
  return limitShooting(r, found);
}

function personality(a: PlayerAttributes, position: PlayerPosition): PlayerPersonality {
  if (a.aggression >= 80) return "AGGRESSIVE";
  if (position !== "GK" && a.dribbling >= 80 && a.vision >= 70) return "ADVENTUROUS";
  if (a.aggression <= 50 && a.composure >= 60) return "CAUTIOUS";
  return "NORMAL";
}

export function toPlayer(r: Row): ImportedPlayer {
  const positions = r.player_positions!.split(",").map((p) => {
    const mapped = POSITIONS[p.trim()];
    if (!mapped) throw new Error(`Unknown position "${p}" for player ${r.player_id}`);
    return mapped;
  });
  const [first, ...secondaryPositions] = positions;
  const position = first!;
  const a = attributes(r, position);

  return {
    id: r.player_id!,
    name: r.short_name!,
    position,
    personality: personality(a, position),
    attributes: toTwenty(a), // traits and personality above use the 1-99 values
    traits: traits(r, position, a),
    secondaryPositions,
    overall: num(r, "overall"),
    potential: num(r, "potential"),
    age: num(r, "age"),
    heightCm: num(r, "height_cm"),
    preferredFoot: r.preferred_foot === "Left" ? "LEFT" : "RIGHT",
    weakFoot: num(r, "weak_foot"),
    club: r.club_name!,
    nationality: r.nationality_name!,
  };
}

const [input, output = "players.json", minOverall = "0"] = process.argv.slice(2);
if (!input) throw new Error("Usage: npx tsx import-players.ts <input.csv> [output.json] [minOverall]");

const rows: Row[] = parse(readFileSync(input, "utf8"), { columns: true, bom: true, skip_empty_lines: true });
const players = rows.filter((r) => Number(r.overall) >= Number(minOverall)).map(toPlayer);
writeFileSync(output, JSON.stringify(players));
console.log(`Wrote ${players.length} players to ${output}`);