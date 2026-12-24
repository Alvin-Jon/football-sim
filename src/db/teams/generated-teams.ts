import type {
  Player,
  PlayerAttributes,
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

const TEAM_SEEDS = [
  { id: "REDWOOD", name: "Redwood Rovers", color: "#b83232" },
  { id: "COASTAL", name: "Coastal City", color: "#2684a8" },
  { id: "IRONHAVEN", name: "Ironhaven FC", color: "#555b66" },
  { id: "EASTVALE", name: "Eastvale United", color: "#4b8b45" },
  { id: "LAKESHORE", name: "Lakeshore FC", color: "#4361a8" },
  { id: "WESTPORT", name: "Westport Athletic", color: "#b7792b" },
] as const;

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
  "Adrian",
  "Amir",
  "Bruno",
  "Caleb",
  "Dario",
  "Ethan",
  "Felix",
  "Hugo",
  "Isaac",
  "Jonas",
  "Kian",
  "Leon",
  "Aaron",
  "Aiden",
  "Alexander",
  "Andre",
  "Anthony",
  "Arthur",
  "Austin",
  "Benjamin",
  "Blake",
  "Callum",
  "Cameron",
  "Damian",
  "Daniel",
  "David",
  "Declan",
  "Dominic",
  "Dylan",
  "Elijah",
  "Elliot",
  "Emmanuel",
  "Enzo",
  "Evan",
  "Gabriel",
  "Gideon",
  "Grayson",
  "Isaiah",
  "Jasper",
  "Julian",
  "Kai",
  "Liam",
  "Logan",
  "Lucas",
  "Malik",
  "Marcus",
  "Mateo",
  "Micah",
  "Nathan",
  "Nicholas",
  "Noah",
  "Oliver",
  "Oscar",
  "Raphael",
  "Reuben",
  "Roman",
  "Samuel",
  "Sebastian",
  "Silas",
  "Theo",
  "Thomas",
  "Victor",
  "Xavier",
  "Zane",
];

const LAST_NAMES = [
  "Bennett",
  "Carter",
  "Duarte",
  "Evans",
  "Fischer",
  "Grant",
  "Hayes",
  "Ivanov",
  "James",
  "Keller",
  "Lopez",
  "Morris",
  "Anderson",
  "Armstrong",
  "Bailey",
  "Baker",
  "Brooks",
  "Campbell",
  "Collins",
  "Cooper",
  "Crawford",
  "Edwards",
  "Foster",
  "Garcia",
  "Graham",
  "Harrison",
  "Henderson",
  "Howard",
  "Hughes",
  "Jackson",
  "Johnson",
  "Kennedy",
  "Lewis",
  "Marshall",
  "Mitchell",
  "Morgan",
  "Nelson",
  "Parker",
  "Petrov",
  "Phillips",
  "Powell",
  "Reed",
  "Richardson",
  "Roberts",
  "Rodriguez",
  "Russell",
  "Sanchez",
  "Scott",
  "Stewart",
  "Thompson",
  "Turner",
  "Walker",
  "Ward",
  "Watson",
  "White",
  "Williams",
  "Wilson",
  "Young",
  "Okafor",
  "Adeyemi",
  "Bello",
  "Eze",
  "Ibrahim",
  "Mensah",
  "Nwosu",
  "Obi",
  "Ogunleye",
  "Okoro",
  "Olawale",
  "Osei",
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

function randomSkill(random: () => number): number {
  return 8 + Math.min(9, Math.floor(random() * 10));
}

function createPlayer(
  teamId: string,
  formationSlotId: string,
  position: Player["position"],
  playerNumber: number,
  random: () => number,
): Player {
  const nameIndex = playerNumber;
  const firstName = FIRST_NAMES[Math.floor(nameIndex / LAST_NAMES.length)];
  const lastName = LAST_NAMES[nameIndex % LAST_NAMES.length];

  if (firstName === undefined || lastName === undefined) {
    throw new Error(`No generated name available for player ${playerNumber}`);
  }

  const attributes: PlayerAttributes = {
    pace: randomSkill(random),
    acceleration: randomSkill(random),
    stamina: randomSkill(random),
    strength: randomSkill(random),
    agility: randomSkill(random),
    jumping: randomSkill(random),
    condition: 100,
    matchFitness: 100,
    injuryProneness: randomSkill(random),
    passing: randomSkill(random),
    shooting: randomSkill(random),
    crossing: randomSkill(random),
    dribbling: randomSkill(random),
    ballControl: randomSkill(random),
    tackling: randomSkill(random),
    heading: randomSkill(random),
    workRate: randomSkill(random),
    setPiece: randomSkill(random),
    vision: randomSkill(random),
    decisions: randomSkill(random),
    positioning: randomSkill(random),
    anticipation: randomSkill(random),
    composure: randomSkill(random),
    aggression: randomSkill(random),
    teamwork: randomSkill(random),
    concentration: randomSkill(random),
    reflexes: randomSkill(random),
    handling: randomSkill(random),
    oneOnOnes: randomSkill(random),
    aerialAbility: randomSkill(random),
    commandOfArea: randomSkill(random),
    communication: randomSkill(random),
  };

  return {
    id: `${teamId.toLowerCase()}-${formationSlotId.toLowerCase()}`,
    name: `${firstName} ${lastName}`,
    position,
    personality: randomItem(PERSONALITIES, random),
    attributes,
    traits: [],
  };
}

export function generateExtraTeams(random: () => number = Math.random): Team[] {
  return TEAM_SEEDS.map((teamSeed, teamIndex) => {
    const formation = randomItem(FORMATIONS, random);
    const players = formation.slots.map((slot, playerIndex) =>
      createPlayer(
        teamSeed.id,
        slot.id,
        slot.position,
        teamIndex * 11 + playerIndex,
        random,
      ),
    );
    const setPieceTaker = randomItem(
      players.filter((player) => player.position !== "GK"),
      random,
    );

    return {
      ...teamSeed,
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
