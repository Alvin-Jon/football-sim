import type { Player } from "../football-simulation/types/player.types.js";
import type { FormationDefinition } from "../football-simulation/types/formation.types.js";
import {
  ATTACKING,
  DEFENSIVE,
  type ManagerAction,
  type ManagerBrain,
  type ManagerView,
  type Rate,
  type SquadPlayer,
  type SquadView,
  type TacticsChange,
} from "./manager.service.js";

type Shape = "ATTACK" | "DEFEND" | "BASE";

// Swapping flanks doesn't change a player's job, so it can't fix poor form.
const MIRRORS = ["LB|RB", "RB|LB", "LW|RW", "RW|LW", "LAM|RAM", "RAM|LAM"];

// Try every formation and keep the one whose best XI rates highest.
export function pickFormation<P extends Player>(
  squad: P[],
  formations: FormationDefinition[],
  pickXI: (squad: P[], formation: FormationDefinition) => P[],
  rate: Rate<P>,
): { formation: FormationDefinition; xi: P[]; total: number } {
  const options = formations.flatMap((formation) => {
    try {
      const xi = pickXI(squad, formation);
      const total = xi.reduce(
        (sum, p, i) => sum + (rate(p, formation.slots[i]!.position) ?? 0), 0);
      return [{ formation, xi, total }];
    } catch {
      return []; // this squad can't fill it
    }
  });
  const best = options.sort((a, b) => b.total - a.total)[0];
  if (!best) throw new Error("No formation can be filled");
  return best;
}

// Pre-match plan from the gap in average XI rating. {} keeps the club's plan.
export function openingTactics(ownRating: number, theirRating: number): TacticsChange {
  const gap = ownRating - theirRating;
  if (gap <= -4) {
    return { style: "COUNTER_ATTACKING", mentality: "DEFENSIVE", pressing: "OWN_HALF", defensiveLine: "DEEP" };
  }
  if (gap >= 4) {
    return { style: "POSSESSION", mentality: "ATTACKING", pressing: "ALL_OVER_PITCH", defensiveLine: "HIGH" };
  }
  return {};
}

export class RuleManager<P extends SquadPlayer> implements ManagerBrain {
  private reds = 0;
  private situationalSubs = 0;
  private readonly adjusted = new Set<string>(); // poor performers already dealt with

  constructor(
    private readonly squad: P[], // starters and bench
    private readonly rate: Rate<P>,
    private readonly gamePlan: TacticsChange, // all four settings
    private readonly baseFormation: string,
  ) {}

  async decide(view: ManagerView): Promise<ManagerAction[]> {
    const shape = this.shape(view);
    const before = this.situationalSubs;
    const subs = this.substitutions(view, shape);
    const reshape = this.formation(view, shape, this.situationalSubs > before);
    // Never reorganise and fix a poor performer in the same stoppage.
    const fixes = reshape.length === 0 ? this.poorForm(view, subs) : [];
    return [...this.tactics(view), ...subs, ...reshape, ...fixes];
  }

  private tactics(view: ManagerView): ManagerAction[] {
    const margin = view.goalsFor - view.goalsAgainst;
    const { minute, opponent } = view;
    const wanted: TacticsChange = { ...this.gamePlan };

    // Read the opponent.
    if (opponent.defensiveLine === "HIGH" || opponent.defensiveLine === "VERY_HIGH") {
      wanted.style = "DIRECT";
    }
    const sittingDeep =
      opponent.defensiveLine === "DEEP" || opponent.defensiveLine === "VERY_DEEP" ||
      opponent.pressing === "OWN_HALF";
    if (margin < 0 && sittingDeep) {
      wanted.pressing = "ALL_OVER_PITCH";
      wanted.defensiveLine = "HIGH";
    }
    // Level but being outplayed: tighten up.
    if (margin === 0 && minute >= 30 && opponent.xg - view.xg >= 0.8) {
      wanted.mentality = "DEFENSIVE";
    }

    // Score and time.
    if (margin < 0 && minute >= 80) {
      Object.assign(wanted, { mentality: "VERY_ATTACKING", pressing: "ALL_OVER_PITCH", defensiveLine: "HIGH" });
    } else if (margin < 0 && minute >= 65) {
      wanted.mentality = "ATTACKING";
    } else if (margin > 0 && minute >= 75) {
      Object.assign(wanted, { mentality: "DEFENSIVE", defensiveLine: "DEEP" });
    }

    // Red cards override the rest.
    if (view.men < opponent.men) {
      Object.assign(wanted, {
        mentality: margin < 0 && minute >= 75 ? "BALANCED" : "DEFENSIVE",
        pressing: "OWN_HALF",
        defensiveLine: "DEEP",
      });
    } else if (view.men > opponent.men) {
      Object.assign(wanted, {
        mentality: margin <= 0 ? "ATTACKING" : "BALANCED",
        pressing: "ALL_OVER_PITCH",
        defensiveLine: "HIGH",
      });
    }

    const changed = Object.entries(wanted).some(
      ([key, value]) => view.tactics[key as keyof typeof view.tactics] !== value);
    return changed ? [{ type: "SET_TACTICS", tactics: wanted }] : [];
  }

  private shape(view: ManagerView): Shape {
    const margin = view.goalsFor - view.goalsAgainst;
    if (margin < 0 && view.minute >= 65) return "ATTACK";
    if (view.men < view.opponent.men) return "DEFEND";
    if (view.men > view.opponent.men && margin <= 0) return "ATTACK";
    if (margin > 0 && view.minute >= 75) return "DEFEND";
    return "BASE";
  }

  private formation(view: ManagerView, shape: Shape, subbed: boolean): ManagerAction[] {
    if (!view.canSubstitute) return []; // wait for a stoppage

    const base = (name: string) => Number(name === this.baseFormation);
    const key = shape === "ATTACK" ? "attackers" : "defenders";
    const wanted =
      shape === "BASE"
        ? this.baseFormation
        : [...view.formations].sort(
            (a, b) => b[key] - a[key] || base(b.name) - base(a.name))[0]!.name;

    const reds = view.onPitch.filter((p) => p.sentOff).length;
    const newRed = reds !== this.reds;
    this.reds = reds;

    return wanted !== view.formation || newRed || subbed
      ? [{ type: "CHANGE_FORMATION", formation: wanted }]
      : [];
  }

  private substitutions(view: ManagerView, shape: Shape): ManagerAction[] {
    if (!view.canSubstitute || view.subsLeft === 0) return [];

    const used = new Set<string>();
    const gone = new Set<string>();
    const actions: ManagerAction[] = [];
    const active = view.onPitch.filter((p) => !p.sentOff && p.position !== "GK");
    const swap = (out: SquadView, onId: string) => {
      used.add(onId);
      gone.add(out.id);
      actions.push({ type: "SUBSTITUTE", offId: out.id, onId });
    };

    // Match the situation: at most two such changes in a match.
    if (shape !== "BASE" && view.minute >= 60 && this.situationalSubs < 2) {
      const [from, to] = shape === "ATTACK" ? [DEFENSIVE, ATTACKING] : [ATTACKING, DEFENSIVE];
      const candidates = active
        .filter((p) => from.includes(p.position))
        .sort((a, b) => a.stamina - b.stamina);
      const enough = shape === "ATTACK" ? candidates.length > 3 : candidates.length > 1;
      const incoming = view.bench
        .filter((b) => b.available && to.includes(b.position))
        .map((b) => ({ id: b.id, rating: this.ratingOf(b.id, b.position) ?? 0 }))
        .sort((a, b) => b.rating - a.rating)[0];

      if (enough && incoming) {
        swap(candidates[0]!, incoming.id);
        this.situationalSubs++;
      }
    }

    // Tiredness: your existing rule.
    if (view.minute >= 55) {
      const tired = active
        .map((p) => ({ ...p, need: p.stamina - (p.yellowCards > 0 ? 10 : 0) }))
        .filter((p) => p.need < 65)
        .sort((a, b) => a.need - b.need);

      for (const out of tired) {
        if (actions.length >= Math.min(2, view.subsLeft)) break;
        if (gone.has(out.id)) continue;

        const floor = (this.ratingOf(out.id, out.position) ?? 0) - 10;
        const best = view.bench
          .filter((b) => b.available && !used.has(b.id))
          .map((b) => ({ id: b.id, rating: this.ratingOf(b.id, out.position) }))
          .filter((b): b is { id: string; rating: number } =>
            b.rating !== null && b.rating >= floor)
          .sort((a, b) => b.rating - a.rating)[0];

        if (best) swap(out, best.id);
      }
    }
    return actions;
  }

  // 1. swap him with a teammate, 2. move him and bring someone on, 3. take him off.
  private poorForm(view: ManagerView, done: ManagerAction[]): ManagerAction[] {
    if (!view.canSubstitute || view.minute < 35) return [];

    const subbed = done.flatMap((a) => (a.type === "SUBSTITUTE" ? [a] : []));
    const gone = new Set(subbed.map((a) => a.offId));
    const used = new Set(subbed.map((a) => a.onId));
    const active = view.onPitch.filter(
      (p) => !p.sentOff && p.position !== "GK" && !gone.has(p.id));

    const worst = active
      .filter((p) => p.form !== null && p.form < 5.5 && !this.adjusted.has(p.id))
      .sort((a, b) => a.form! - b.form!)[0];
    if (!worst) return [];

    const own = this.ratingOf(worst.id, worst.position) ?? 0;
    const fits = (id: string, slot: SquadView["position"], level: number) => {
      const rating = this.ratingOf(id, slot);
      return rating !== null && rating >= level - 6;
    };
    // Teammates whose position he can also play, weakest form first.
    const mates = active
      .filter((m) => m.id !== worst.id && m.position !== worst.position &&
        !MIRRORS.includes(`${worst.position}|${m.position}`) &&
        (m.form ?? 6) < 7 && fits(worst.id, m.position, own))
      .sort((a, b) => (a.form ?? 6) - (b.form ?? 6));

    const swapWith = mates.find((m) =>
      fits(m.id, worst.position, this.ratingOf(m.id, m.position) ?? 0));
    if (swapWith) {
      this.adjusted.add(worst.id);
      return [{ type: "SWAP_POSITIONS", aId: worst.id, bId: swapWith.id }];
    }

    if (view.subsLeft <= subbed.length) return [];
    const incoming = view.bench
      .filter((b) => b.available && !used.has(b.id) && fits(b.id, worst.position, own))
      .sort((a, b) =>
        this.ratingOf(b.id, worst.position)! - this.ratingOf(a.id, worst.position)!)[0];
    if (!incoming) return [];

    this.adjusted.add(worst.id);
    const mate = mates[0];
    if (mate) {
      // The newcomer takes the teammate's slot, then the two trade places.
      return [
        { type: "SUBSTITUTE", offId: mate.id, onId: incoming.id },
        { type: "SWAP_POSITIONS", aId: incoming.id, bId: worst.id },
      ];
    }
    return [{ type: "SUBSTITUTE", offId: worst.id, onId: incoming.id }];
  }

  private ratingOf(id: string, slot: SquadView["position"]): number | null {
    const player = this.squad.find((p) => p.id === id);
    return player ? this.rate(player, slot) : null;
  }
}