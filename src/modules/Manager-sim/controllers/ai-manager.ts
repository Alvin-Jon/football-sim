import type { PlayerPosition } from "../../football-simulation/types/player.types.js";
import { debugLog } from "../../football-simulation/utils/debug-log.js";
import { MAX_SUBS } from "../manager.service.js";
import type { ManagerProfile } from "./manager-profile.js";
import type {
  ManagerAction,
  ManagerBrain,
  ManagerView,
  TacticsChange,
} from "../manager.service.js";

/** Wrap any provider: take a prompt, return the model's text. */
export type AskModel = (system: string, user: string) => Promise<string>;

type ManagerPlayer = ManagerView["onPitch"][number] | ManagerView["bench"][number];

const TACTIC_VALUES = {
  style: ["POSSESSION", "TIKI_TAKA", "GEGENPRESS", "COUNTER_ATTACKING", "DIRECT", "WING_PLAY"],
  mentality: ["VERY_DEFENSIVE", "DEFENSIVE", "BALANCED", "ATTACKING", "VERY_ATTACKING"],
  pressing: ["ALL_OVER_PITCH", "MID_BLOCK", "OWN_HALF"],
  defensiveLine: ["VERY_DEEP", "DEEP", "STANDARD", "HIGH", "VERY_HIGH"],
} as const;

const PLAYER_POSITIONS = new Set<string>([
  "GK", "CB", "LB", "RB", "DM", "LAM", "RAM", "CM", "AM", "LW", "RW", "ST",
]);
const MAX_SUBS_PER_STOPPAGE = 2;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPlayerPosition(value: unknown): value is PlayerPosition {
  return typeof value === "string" && PLAYER_POSITIONS.has(value);
}

function hasUniqueActionTypes(actions: unknown[]): boolean {
  const types = new Set<string>();
  for (const action of actions) {
    if (!isRecord(action) || typeof action.type !== "string" || types.has(action.type)) {
      return false;
    }
    types.add(action.type);
  }
  return true;
}

function isTacticsChange(value: unknown): value is TacticsChange {
  if (!isRecord(value)) return false;
  return Object.entries(value).every(([key, setting]) => {
    if (key === "offsideTrap") return typeof setting === "boolean";
    if (!Object.hasOwn(TACTIC_VALUES, key) || typeof setting !== "string") {
      return false;
    }
    const values = TACTIC_VALUES[key as keyof typeof TACTIC_VALUES];
    return (values as readonly string[]).includes(setting);
  });
}

function isAction(value: unknown, view: ManagerView): value is ManagerAction {
  if (!isRecord(value)) return false;
  if (value.type === "SET_TACTICS") return isTacticsChange(value.tactics);
  if (
    value.type !== "MAKE_CHANGES" ||
    !view.canSubstitute ||
    !Array.isArray(value.subs) ||
    value.subs.length > Math.min(MAX_SUBS_PER_STOPPAGE, view.subsLeft) ||
    typeof value.formation !== "string" ||
    !isRecord(value.positions)
  ) return false;

  const formation = view.formations.find(({ name }) => name === value.formation);
  if (!formation) return false;

  const activeIds = new Set(
    view.onPitch.filter((player) => !player.sentOff).map((player) => player.id),
  );
  const availableIds = new Set(
    view.bench.filter((player) => player.available).map((player) => player.id),
  );
  const usedOut = new Set<string>();
  const usedOn = new Set<string>();
  const playersById = new Map<string, ManagerPlayer>([
    ...view.onPitch.map((player) => [player.id, player] as const),
    ...view.bench.map((player) => [player.id, player] as const),
  ]);

  for (const sub of value.subs) {
    if (!isRecord(sub) || typeof sub.offId !== "string" || typeof sub.onId !== "string") {
      return false;
    }
    if (
      !activeIds.has(sub.offId) ||
      !availableIds.has(sub.onId) ||
      usedOut.has(sub.offId) ||
      usedOn.has(sub.onId)
    ) return false;
    activeIds.delete(sub.offId);
    activeIds.add(sub.onId);
    usedOut.add(sub.offId);
    usedOn.add(sub.onId);
  }

  const playerIds = Object.keys(value.positions);
  if (
    playerIds.length !== activeIds.size ||
    playerIds.some((id) => !activeIds.has(id))
  ) return false;

  const slotCounts = new Map<PlayerPosition, number>();
  for (const slot of formation.slots) {
    slotCounts.set(slot, (slotCounts.get(slot) ?? 0) + 1);
  }
  const assignedCounts = new Map<PlayerPosition, number>();
  const hasKeeper = [...activeIds].some(
    (id) => playersById.get(id)?.naturalPosition === "GK",
  );
  const canBringKeeper =
    MAX_SUBS - view.subsLeft + value.subs.length < MAX_SUBS &&
    view.bench.some(
      (player) => player.available && player.naturalPosition === "GK",
    );
  const emergencyGoal = !hasKeeper && !canBringKeeper;

  for (const [id, position] of Object.entries(value.positions)) {
    if (!isPlayerPosition(position)) return false;
    const player = playersById.get(id);
    if (
      !player ||
      (player.ratings[position] === undefined &&
        !(position === "GK" && emergencyGoal))
    ) {
      return false;
    }
    const slot = position;
    const count = (assignedCounts.get(slot) ?? 0) + 1;
    if (count > (slotCounts.get(slot) ?? 0)) return false;
    assignedCounts.set(slot, count);
  }
  return true;
}

export class AIManager implements ManagerBrain {
  constructor(
    private readonly profile: ManagerProfile,
    private readonly ask: AskModel,
    private readonly fallback: ManagerBrain,
    private readonly timeoutMs = 30_000,
  ) {}

  async decide(view: ManagerView): Promise<ManagerAction[]> {
    const system = [
      "You manage a football team. Stay in character with this profile (dials are 1-20):",
      JSON.stringify(this.profile),
      "patience: slow to sub poor performers. adaptability: fits the plan to squad and opponent.",
      "risk: chases early. rotation: replaces tired players early. loyalty: trusts starters.",
      "Reply with only a JSON array of actions, [] for none. Shapes:",
      '{"type":"SET_TACTICS","tactics":{"style","mentality","pressing","defensiveLine"}}',
      '{"type":"MAKE_CHANGES","subs":[{"offId","onId"}],"formation":"name","positions":{"playerId":"slot"}}',
      "Do not substitute a player for poor form until he has played at least 30 minutes. Fatigue, tactical, and forced changes may happen earlier.",
      "style: POSSESSION|TIKI_TAKA|GEGENPRESS|COUNTER_ATTACKING|DIRECT|WING_PLAY.",
      "mentality: VERY_DEFENSIVE|DEFENSIVE|BALANCED|ATTACKING|VERY_ATTACKING.",
      "pressing: ALL_OVER_PITCH|MID_BLOCK|OWN_HALF. defensiveLine: VERY_DEEP|DEEP|STANDARD|HIGH|VERY_HIGH.",
      "MAKE_CHANGES only if canSubstitute. positions lists every player who will be active.",
    ].join("\n");

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const reply = await Promise.race([
        this.ask(system, JSON.stringify(view)),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("timeout")), this.timeoutMs);
        }),
      ]);
      const json = reply.slice(reply.indexOf("["), reply.lastIndexOf("]") + 1);
      const actions: unknown = JSON.parse(json);
      if (
        !Array.isArray(actions) ||
        actions.length > 2 ||
        !actions.every((action) => isAction(action, view)) ||
        !hasUniqueActionTypes(actions)
      ) {
        throw new Error("Model returned invalid manager actions");
      }
      return actions;
    } catch (error) {
      debugLog(`[ai manager ${this.profile.name}] using rules: ${String(error)}`);
      return this.fallback.decide(view);
    } finally {
      clearTimeout(timer);
    }
  }
}