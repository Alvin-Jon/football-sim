import type { FormationDefinition } from "../types/formation.types.js";

export const FORMATION_442: FormationDefinition = {
  name: "4-4-2",

  slots: [
    // Goalkeeper
    {
      id: "GK",
      position: "GK",
      attackingPosition: { x: 5, y: 50 },
      defensivePosition: { x: 5, y: 50 },
    },

    // Defenders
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

    // Wingbacks
    {
      id: "LAM",
      position: "LAM",
      attackingPosition: { x: 62, y: 8 },
      defensivePosition: { x: 34, y: 8 },
    },
    {
      id: "RAM",
      position: "RAM",
      attackingPosition: { x: 62, y: 92 },
      defensivePosition: { x: 34, y: 92 },
    },
    // Central Midfielders
    {
      id: "LCM",
      position: "DM",
      attackingPosition: { x: 48, y: 34 },
      defensivePosition: { x: 35, y: 34 },
    },
    {
      id: "RCM",
      position: "AM",
      attackingPosition: { x: 48, y: 66 },
      defensivePosition: { x: 35, y: 66 },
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