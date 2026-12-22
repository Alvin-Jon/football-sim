import type { FormationDefinition } from "../types/formation.types.js";

export const FORMATION_442_DIAMOND: FormationDefinition = {
  name: "4-4-2 Diamond",

  slots: [
    // Goalkeeper
    {
      id: "GK",
      position: "GK",
      attackingPosition: { x: 5, y: 50 },
      defensivePosition: { x: 5, y: 50 },
    },

    // Back Four
    {
      id: "LB",
      position: "LB",
      attackingPosition: { x: 42, y: 12 },
      defensivePosition: { x: 18, y: 12 },
    },
    {
      id: "LCB",
      position: "CB",
      attackingPosition: { x: 29, y: 38 },
      defensivePosition: { x: 16, y: 38 },
    },
    {
      id: "RCB",
      position: "CB",
      attackingPosition: { x: 29, y: 62 },
      defensivePosition: { x: 16, y: 62 },
    },
    {
      id: "RB",
      position: "RB",
      attackingPosition: { x: 42, y: 88 },
      defensivePosition: { x: 18, y: 88 },
    },

    // Defensive Midfielder (Diamond Base)
    {
      id: "DM",
      position: "DM",
      attackingPosition: { x: 48, y: 50 },
      defensivePosition: { x: 32, y: 50 },
    },

    // Central Midfielders (Diamond Sides)
    {
      id: "LCM",
      position: "CM",
      attackingPosition: { x: 58, y: 30 },
      defensivePosition: { x: 39, y: 30 },
    },
    {
      id: "RCM",
      position: "CM",
      attackingPosition: { x: 58, y: 70 },
      defensivePosition: { x: 39, y: 70 },
    },

    // Attacking Midfielder (Diamond Tip)
    {
      id: "AM",
      position: "AM",
      attackingPosition: { x: 70, y: 50 },
      defensivePosition: { x: 52, y: 50 },
    },

    // Two Strikers
    {
      id: "LST",
      position: "ST",
      attackingPosition: { x: 88, y: 38 },
      defensivePosition: { x: 68, y: 38 },
    },
    {
      id: "RST",
      position: "ST",
      attackingPosition: { x: 88, y: 62 },
      defensivePosition: { x: 68, y: 62 },
    },
  ],
};