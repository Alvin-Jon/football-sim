import type {
  Player,
  PlayerPersonality,
} from "../../modules/football-simulation/types/player.types.js";
import type {
  DefensiveLine,
  PressingStyle,
  Team,
  TeamMentality,
  TeamStyle,
} from "../../modules/football-simulation/types/team.types.js";
import type {
  FormationDefinition,
  FormationFluidity,
} from "../../modules/football-simulation/types/formation.types.js";
import {
  FORMATION_343,
  FORMATION_433,
  FORMATION_4123,
  FORMATION_4231_CM,
  FORMATION_4231_DM,
  FORMATION_442_DIAMOND,
  FORMATION_442
} from "../../modules/football-simulation/formations/index.js";
import { createAttributes, type PlayerClass } from "../utils/player-class.js";

const TEAM_SEEDS: readonly {
  id: string;
  name: string;
  color: string;
  playerClass: PlayerClass;
}[] = [
  { id: "REDWOOD", name: "Redwood Rovers", color: "#b83232", playerClass: "ELITE" },
  { id: "COASTAL", name: "Coastal City", color: "#2684a8", playerClass: "HIGH" },
  { id: "IRONHAVEN", name: "Ironhaven FC", color: "#555b66", playerClass: "HIGH" },
  { id: "EASTVALE", name: "Eastvale United", color: "#4b8b45", playerClass: "NORMAL" },
  { id: "LAKESHORE", name: "Lakeshore City", color: "#4361a8", playerClass: "NORMAL" },
  { id: "WESTPORT", name: "Westport Athletic", color: "#b7792b", playerClass: "ELITE" },
];

const FORMATIONS: FormationDefinition[] = [
  FORMATION_343,
  FORMATION_433,
  FORMATION_4123,
  FORMATION_4231_CM,
  FORMATION_4231_DM,
  FORMATION_442_DIAMOND,
  FORMATION_442
];

const FIRST_NAMES = [
  "Adrian", "Amir", "Bruno", "Caleb", "Dario", "Ethan", "Felix", "Hugo",
  "Isaac", "Jonas", "Kian", "Leon", "Aaron", "Aiden", "Alexander", "Andre",
  "Anthony", "Arthur", "Austin", "Benjamin", "Blake", "Callum", "Cameron", "Damian",
  "Daniel", "David", "Declan", "Dominic", "Dylan", "Elijah", "Elliot", "Emmanuel",
  "Enzo", "Evan", "Gabriel", "Gideon", "Grayson", "Isaiah", "Jasper", "Julian",
  "Kai", "Liam", "Logan", "Lucas", "Malik", "Marcus", "Mateo", "Micah",
  "Nathan", "Nicholas", "Noah", "Oliver", "Oscar", "Raphael", "Reuben", "Roman",
  "Samuel", "Sebastian", "Silas", "Theo", "Thomas", "Victor", "Xavier", "Zane",
];

const LAST_NAMES = [
  "Bennett", "Carter", "Duarte", "Evans", "Fischer", "Grant", "Hayes", "Ivanov",
  "James", "Keller", "Lopez", "Morris", "Anderson", "Armstrong", "Bailey", "Baker",
  "Brooks", "Campbell", "Collins", "Cooper", "Crawford", "Edwards", "Foster", "Garcia",
  "Graham", "Harrison", "Henderson", "Howard", "Hughes", "Jackson", "Johnson", "Kennedy",
  "Lewis", "Marshall", "Mitchell", "Morgan", "Nelson", "Parker", "Petrov", "Phillips",
  "Powell", "Reed", "Richardson", "Roberts", "Rodriguez", "Russell", "Sanchez", "Scott",
  "Stewart", "Thompson", "Turner", "Walker", "Ward", "Watson", "White", "Williams",
  "Wilson", "Young", "Okafor", "Adeyemi", "Bello", "Eze", "Ibrahim", "Mensah",
  "Nwosu", "Obi", "Ogunleye", "Okoro", "Olawale", "Osei",
];

const STYLES: TeamStyle[] = [
  "POSSESSION",
  "TIKI_TAKA",
  "GEGENPRESS",
  "COUNTER_ATTACKING",
  "DIRECT",
  "WING_PLAY",
];
const MENTALITIES: TeamMentality[] = [
  "VERY_DEFENSIVE",
  "DEFENSIVE",
  "BALANCED",
  "ATTACKING",
  "VERY_ATTACKING",
];
const FLUIDITIES: FormationFluidity[] = ["RIGID", "FLUID"];
const PRESSING_STYLES: PressingStyle[] = [
  "ALL_OVER_PITCH",
  "MID_BLOCK",
  "OWN_HALF",
];
const DEFENSIVE_LINES: DefensiveLine[] = [
  "VERY_DEEP",
  "DEEP",
  "STANDARD",
  "HIGH",
  "VERY_HIGH",
];
const PERSONALITIES: PlayerPersonality[] = [
  "AGGRESSIVE",
  "ADVENTUROUS",
  "CAUTIOUS",
  "NORMAL",
];

function randomItem<T>(items: readonly T[], random: () => number): T {
  const index = Math.min(items.length - 1, Math.floor(random() * items.length));
  const item = items[index];

  if (item === undefined) {
    throw new Error("Cannot select a random item from an empty list");
  }

  return item;
}

function createPlayer(
  teamId: string,
  formationSlotId: string,
  position: Player["position"],
  playerNumber: number,
  playerClass: PlayerClass,
  random: () => number,
): Player {
  const firstName = FIRST_NAMES[Math.floor(playerNumber / LAST_NAMES.length)];
  const lastName = LAST_NAMES[playerNumber % LAST_NAMES.length];

  if (firstName === undefined || lastName === undefined) {
    throw new Error(`No generated name available for player ${playerNumber}`);
  }

  return {
    id: `${teamId.toLowerCase()}-${formationSlotId.toLowerCase()}`,
    name: `${firstName} ${lastName}`,
    position,
    personality: randomItem(PERSONALITIES, random),
    attributes: createAttributes(position, playerClass, random),
    traits: [],
  };
}

export function generateExtraTeams(random: () => number = Math.random): Team[] {
  return TEAM_SEEDS.map(({ playerClass, ...teamInfo }, teamIndex) => {
    const formation = randomItem(FORMATIONS, random);
    const players = formation.slots.map((slot, playerIndex) =>
      createPlayer(
        teamInfo.id,
        slot.id,
        slot.position,
        teamIndex * 11 + playerIndex,
        playerClass,
        random,
      ),
    );
    const setPieceTaker = randomItem(
      players.filter((player) => player.position !== "GK"),
      random,
    );

    return {
      ...teamInfo,
      formation,
      players,
      tactics: {
        style: randomItem(STYLES, random),
        mentality: randomItem(MENTALITIES, random),
        formationFluidity: randomItem(FLUIDITIES, random),
        setPieceTakerId: setPieceTaker.id,
        cornerAttackersInBox: 1 + Math.floor(random() * 9),
        pressing: randomItem(PRESSING_STYLES, random),
        defensiveLine: randomItem(DEFENSIVE_LINES, random),
      },
    };
  });
}

export const EXTRA_TEAMS = generateExtraTeams();