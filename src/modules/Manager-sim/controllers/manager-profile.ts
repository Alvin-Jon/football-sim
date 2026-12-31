import {
  FORMATION_343, FORMATION_4123, FORMATION_4231_CM, FORMATION_4231_DM,
  FORMATION_433, FORMATION_442, FORMATION_442_DIAMOND,
} from "../../football-simulation/formations/index.js";
import type { FormationDefinition } from "../../football-simulation/types/formation.types.js";
import type { PlayerAttributes, PlayerPosition } from "../../football-simulation/types/player.types.js";
import type { PlayerTrait } from "../../football-simulation/types/player-traits.types.js";
import type { TeamTactics } from "../../football-simulation/types/team.types.js";
import { positionPenalty } from "../lineUp.js";
import type { Rate } from "../manager.service.js";

export type Plan = Required<
  Pick<TeamTactics, "style" | "mentality" | "pressing" | "defensiveLine">
> &
  Pick<TeamTactics, "offsideTrap">;


export interface ManagerProfile {
  name: string;
  title?: string;
  description: string;
  patience: number;     // high: slow to take off a poor performer
  adaptability: number; // high: fits the team and opponent; low: own vision
  confidence: number;   // how strongly the manager's player opinions influence decisions
  risk: number;         // high: chases early, protects a lead late
  rotation: number;     // high: replaces tired players early
  loyalty: number;      // high: bench must be clearly better
  tactics: Plan;
  formations: { base: string[]; attack: string[]; defend: string[] }; // best first
  likes: {
    attributes: Partial<Record<keyof PlayerAttributes, number>>; // weight 0..1
    traits: Partial<Record<PlayerTrait, number>>; // rating points
  };
}

/* 1..20 dial mapped onto a range. */
export const dial = (value: number, low: number, high: number) =>
  low + ((Math.max(1, Math.min(20, value)) - 1) / 19) * (high - low);

export function fitBonus(
  profile: ManagerProfile,
  player: { attributes: PlayerAttributes; traits?: PlayerTrait[] },
): number {
  let bonus = 0;
  for (const [key, weight] of Object.entries(profile.likes.attributes)) {
    const value = player.attributes[key as keyof PlayerAttributes];
    bonus += ((value ?? 12) - 12) * (weight ?? 0) * 0.4;
  }
  for (const trait of player.traits ?? []) bonus += profile.likes.traits[trait] ?? 0;
  return Math.max(-6, Math.min(6, bonus));
}

type Rated = {
  naturalPosition: PlayerPosition;
  ratings: Partial<Record<PlayerPosition, number>>;
  attributes: PlayerAttributes;
  traits?: PlayerTrait[];
};

export const opinion = (profile: ManagerProfile, player: Rated) =>
  (player.ratings[player.naturalPosition] ?? 0) + fitBonus(profile, player);

/** Negative: doubts him. Positive: trusts him. Range -1..1. */
export function confidenceIn(
  profile: ManagerProfile,
  player: Rated,
  standard: number,
) {
  const level = Math.max(-1, Math.min(1, (opinion(profile, player) - standard) / 8));
  return level * dial(profile.confidence, 0.2, 1);
}

/** Bonus for a preferred formation, on the scale of an XI's total rating. */
export const preference = (list: string[], name: string) => {
  const rank = list.indexOf(name);
  return rank < 0 ? 0 : Math.max(10, 30 - rank * 10);
};

export function openingPlan(
  profile: ManagerProfile,
  club: Plan,
  gap: number, // own average rating minus theirs
): Plan {
  const flexible = profile.adaptability >= 13;
  const offsideTrap = profile.tactics.offsideTrap ?? club.offsideTrap;
  const base = flexible
    ? {
        ...club,
        ...(offsideTrap === undefined ? {} : { offsideTrap }),
      }
    : profile.tactics;
  // A stubborn manager needs a much bigger gap to change his plan.
  const needed = dial(profile.adaptability, 12, 3);
  if (gap <= -needed) {
    return {
      ...base,
      style: "COUNTER_ATTACKING",
      mentality: "DEFENSIVE",
      pressing: "OWN_HALF",
      defensiveLine: "DEEP",
    };
  }
  if (gap >= needed) {
    return {
      ...base,
      style: "POSSESSION",
      mentality: "ATTACKING",
      pressing: "ALL_OVER_PITCH",
      defensiveLine: "HIGH",
    };
  }
  return { ...base };
}

type Pickable = {
  position: PlayerPosition;
  secondaryPositions?: PlayerPosition[];
  attributes: PlayerAttributes;
  traits?: PlayerTrait[];
};

/** Best formation and XI for this manager. xi[i] plays formation.slots[i]. */
export function selectTeam<P extends Pickable>(
  squad: P[],
  formations: FormationDefinition[],
  profile: ManagerProfile,
  rate: Rate<P>,
): { formation: FormationDefinition; xi: P[]; total: number } {
  let best: { formation: FormationDefinition; xi: P[]; total: number; score: number } | undefined;

  for (const formation of formations) {
    const slots = formation.slots.map((s) => s.position);
    type State = {
      score: number;
      total: number;
      previous?: State;
      player?: P;
      slotIndex?: number;
    };
    const fullMask = (1 << slots.length) - 1;
    const states: (State | undefined)[] = new Array(fullMask + 1);
    states[0] = { score: 0, total: 0 };

    for (const player of squad) {
      const bonus = fitBonus(profile, player);
      const options = slots.map((slot) => {
        const penalty = positionPenalty(player.position, player.secondaryPositions ?? [], slot);
        const rating = penalty === null ? null : rate(player, slot);
        return rating === null ? null : rating - penalty!;
      });

      // Descending masks keep each player from being assigned to multiple slots.
      for (let mask = fullMask; mask >= 0; mask--) {
        const state = states[mask];
        if (!state) continue;
        for (let slotIndex = 0; slotIndex < slots.length; slotIndex++) {
          const rating = options[slotIndex];
          const bit = 1 << slotIndex;
          if (rating === null || rating === undefined || mask & bit) continue;

          const nextMask = mask | bit;
          const nextScore = state.score + rating + bonus;
          const existing = states[nextMask];
          if (existing && nextScore <= existing.score) continue;
          states[nextMask] = {
            score: nextScore,
            total: state.total + rating,
            previous: state,
            player,
            slotIndex,
          };
        }
      }
    }

    const full = states[fullMask];
    if (!full) continue;
    const xi = new Array<P>(slots.length);
    let state: State | undefined = full;
    while (state?.previous) {
      if (state.player === undefined || state.slotIndex === undefined) {
        throw new Error("Incomplete manager selection path");
      }
      xi[state.slotIndex] = state.player;
      state = state.previous;
    }

    const weight = dial(profile.adaptability, 1.5, 0.2);
    const score = full.score + preference(profile.formations.base, formation.name) * weight;
    if (!best || score > best.score) best = { formation, xi, total: full.total, score };
  }
  if (!best) throw new Error("No formation can be filled");
  return best;
}

export const PROFILES = {
  pragmatist: {
    name: "Eric Jones",
    title: "The Pragmatist",
    description: "Reads the opponent and fits the plan to the squad.",
    patience: 11, adaptability: 18, confidence: 9, risk: 9, rotation: 12, loyalty: 8,
    tactics: { style: "DIRECT", mentality: "BALANCED", pressing: "MID_BLOCK", defensiveLine: "STANDARD" },
    formations: {
      base: [FORMATION_4231_DM.name, FORMATION_433.name],
      attack: [FORMATION_4231_CM.name, FORMATION_433.name],
      defend: [FORMATION_4231_DM.name, FORMATION_442.name],
    },
    likes: { attributes: { decisions: 0.6, concentration: 0.4 }, traits: {} },
  },
  idealist: {
    name: "Ecbert Neon",
    title: "The Idealist",
    description: "Possession football, his way, whoever the opponent is.",
    patience: 16, adaptability: 4, confidence: 17, risk: 13, rotation: 9, loyalty: 15,
    tactics: { style: "TIKI_TAKA", mentality: "ATTACKING", pressing: "ALL_OVER_PITCH", defensiveLine: "HIGH" },
    formations: {
      base: [FORMATION_433.name, FORMATION_4123.name],
      attack: [FORMATION_343.name, FORMATION_4123.name],
      defend: [FORMATION_433.name, FORMATION_4231_CM.name],
    },
    likes: {
      attributes: { passing: 0.8, vision: 0.6, ballControl: 0.5 },
      traits: { DICTATES_TEMPO: 3, CREATOR: 2 },
    },
  },
  firebrand: {
    name: "Joshua Terdoo",
    title: "The Firebrand",
    description: "Intense pressing, quick to make changes.",
    patience: 4, adaptability: 8, confidence: 7, risk: 17, rotation: 17, loyalty: 4,
    tactics: { style: "GEGENPRESS", mentality: "ATTACKING", pressing: "ALL_OVER_PITCH", defensiveLine: "HIGH" },
    formations: {
      base: [FORMATION_4123.name, FORMATION_343.name],
      attack: [FORMATION_343.name, FORMATION_442_DIAMOND.name],
      defend: [FORMATION_4123.name, FORMATION_442.name],
    },
    likes: { attributes: { workRate: 1 }, traits: { WORKHORSE: 4 } },
  },
  guardian: {
    name: "Allen Scott",
    title: "The Guardian",
    description: "Compact, cautious, trusts his starters.",
    patience: 15, adaptability: 7, confidence: 14, risk: 4, rotation: 7, loyalty: 17,
    tactics: { style: "COUNTER_ATTACKING", mentality: "DEFENSIVE", pressing: "OWN_HALF", defensiveLine: "DEEP" },
    formations: {
      base: [FORMATION_442.name, FORMATION_4231_DM.name],
      attack: [FORMATION_442_DIAMOND.name, FORMATION_433.name],
      defend: [FORMATION_442.name, FORMATION_4231_DM.name],
    },
    likes: {
      attributes: { concentration: 0.7, strength: 0.5, composure: 0.4 },
      traits: { OFFSIDE_TRAPPER: 2 },
    },
  },
  balanced: {
    name: "Alex Morgan",
    title: "The Balanced Baseline",
    description: "Uses no profile-specific player attribute or trait preferences.",
    patience: 11,
    adaptability: 18,
    confidence: 10,
    risk: 9,
    rotation: 10.5,
    loyalty: 8.6,
    tactics: {
      style: "DIRECT",
      mentality: "BALANCED",
      pressing: "MID_BLOCK",
      defensiveLine: "STANDARD",
    },
    formations: { base: [], attack: [], defend: [] },
    likes: { attributes: {}, traits: {} },
  },
  counterattacker: {
    name: "Riley Stone",
    title: "The Counterpuncher",
    description: "Attacks quickly, presses high, and steps up to catch opponents offside.",
    patience: 17,
    adaptability: 17,
    confidence: 10,
    risk: 17,
    rotation: 10,
    loyalty: 10,
    tactics: {
      style: "COUNTER_ATTACKING",
      mentality: "ATTACKING",
      pressing: "ALL_OVER_PITCH",
      defensiveLine: "STANDARD",
      offsideTrap: true,
    },
    formations: {
      base: [FORMATION_4231_CM.name, FORMATION_442.name],
      attack: [FORMATION_4231_CM.name, FORMATION_442.name],
      defend: [FORMATION_442.name, FORMATION_4231_CM.name],
    },
    likes: {
      attributes: { agility: 0.7, pace: 0.8, shooting: 0.7 },
      traits: { WORKHORSE: 3, CREATOR: 3 },
    },
  },
} satisfies Record<string, ManagerProfile>;