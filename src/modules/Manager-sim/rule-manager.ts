import type { Player, PlayerPosition } from "../football-simulation/types/player.types.js";
import type { FormationDefinition } from "../football-simulation/types/formation.types.js";
import { debugLog } from "../football-simulation/utils/debug-log.js";
import { bestLineup, type Lineup } from "./lineUp.js";
import {
  ATTACKING,
  DEFENSIVE,
  type BenchView,
  type ManagerAction,
  type ManagerBrain,
  type ManagerView,
  type Rate,
  type SquadView,
  type TacticsChange,
} from "./manager.service.js";

type Shape = "ATTACK" | "DEFEND" | "BASE";
type Candidate = SquadView | BenchView;
type Sub = { offId: string; onId: string };
type SubReason = "FORCED" | "FATIGUE" | "POOR_FORM" | "SHAPE";

const TIRED = 65; // below this he is a candidate to come off
const EXHAUSTED = 45; // below this even an in-form player is
const IN_FORM = 7.5;
const POOR_FORM = 5.5;
const MOVE_COST = 4; // stops pointless reshuffling
const MIN_NEEDED_GAIN = 0; // urgent substitutions must not weaken the XI
const MAX_SUBS_PER_STOPPAGE = 2;
// Swapping flanks doesn't change a player's job.
const MIRROR: Partial<Record<PlayerPosition, PlayerPosition>> = {
  LB: "RB", RB: "LB", LW: "RW", RW: "LW", LAM: "RAM", RAM: "LAM",
};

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

export class RuleManager implements ManagerBrain {
  private reds = 0;
  private situationalSubs = 0;
  private readonly adjusted = new Set<string>(); // poor performers already dealt with

  constructor(
    private readonly gamePlan: TacticsChange, // all four settings
    private readonly baseFormation: string,
    private readonly teamName = "Manager",
  ) {}

  async decide(view: ManagerView): Promise<ManagerAction[]> {
    const actions = [...this.tactics(view), ...this.changes(view)];
    if (actions.length === 0) {
      debugLog(
        `[manager ${this.teamName}] minute=${view.minute} decision=NO_ACTION formation=${view.formation} reason=no tactical or lineup changes selected`,
      );
    }
    return actions;
  }

  private tactics(view: ManagerView): ManagerAction[] {
    const margin = view.goalsFor - view.goalsAgainst;
    const { minute, opponent } = view;
    const wanted: TacticsChange = { ...this.gamePlan };
    const reasons: string[] = [];

    // Read the opponent.
    if (opponent.defensiveLine === "HIGH" || opponent.defensiveLine === "VERY_HIGH") {
      wanted.style = "DIRECT";
      reasons.push("opponent is using a high defensive line");
    }
    const sittingDeep =
      opponent.defensiveLine === "DEEP" || opponent.defensiveLine === "VERY_DEEP" ||
      opponent.pressing === "OWN_HALF";
    if (margin < 0 && sittingDeep) {
      wanted.pressing = "ALL_OVER_PITCH";
      wanted.defensiveLine = "HIGH";
      reasons.push("trailing against a deep opponent");
    }
    // Level but being outplayed: tighten up.
    if (margin === 0 && minute >= 30 && opponent.xg - view.xg >= 0.8) {
      wanted.mentality = "DEFENSIVE";
      reasons.push("level score while opponent has a clear xG advantage");
    }

    // Score and time.
    if (margin < 0 && minute >= 80) {
      Object.assign(wanted, { mentality: "VERY_ATTACKING", pressing: "ALL_OVER_PITCH", defensiveLine: "HIGH" });
      reasons.push("chasing the score late");
    } else if (margin < 0 && minute >= 65) {
      wanted.mentality = "ATTACKING";
      reasons.push("chasing the score");
    } else if (margin > 0 && minute >= 75) {
      Object.assign(wanted, { mentality: "DEFENSIVE", defensiveLine: "DEEP" });
      reasons.push("protecting a late lead");
    }

    // Red cards override the rest.
    if (view.men < opponent.men) {
      Object.assign(wanted, {
        mentality: margin < 0 && minute >= 75 ? "BALANCED" : "DEFENSIVE",
        pressing: "OWN_HALF",
        defensiveLine: "DEEP",
      });
      reasons.push("playing with fewer players");
    } else if (view.men > opponent.men) {
      Object.assign(wanted, {
        mentality: margin <= 0 ? "ATTACKING" : "BALANCED",
        pressing: "ALL_OVER_PITCH",
        defensiveLine: "HIGH",
      });
      reasons.push("playing with more players");
    }

    const changed = Object.entries(wanted).some(
      ([key, value]) => view.tactics[key as keyof typeof view.tactics] !== value);
    if (!changed) return [];

    debugLog(
      `[manager ${this.teamName}] minute=${minute} decision=SET_TACTICS tactics=${JSON.stringify(wanted)} reason=${reasons.join("; ") || "opening game plan"}`,
    );
    return [{ type: "SET_TACTICS", tactics: wanted }];
  }

  private shape(view: ManagerView): Shape {
    const margin = view.goalsFor - view.goalsAgainst;
    if (margin < 0 && view.minute >= 65) return "ATTACK";
    if (view.men < view.opponent.men) return "DEFEND";
    if (view.men > view.opponent.men && margin <= 0) return "ATTACK";
    if (margin > 0 && view.minute >= 75) return "DEFEND";
    return "BASE";
  }

  private changes(view: ManagerView): ManagerAction[] {
    if (!view.canSubstitute) return [];

    const shape = this.shape(view);
    const active: Candidate[] = view.onPitch.filter((p) => !p.sentOff);
    const reds = view.onPitch.length - active.length;
    const newRed = reds !== this.reds;
    this.reds = reds;

    const bench = view.bench.filter((b) => b.available);
    const noKeeper = !active.some((p) => p.naturalPosition === "GK");
    const emergencyGoal =
      noKeeper && (view.subsLeft === 0 || !bench.some((b) => b.naturalPosition === "GK"));

    // A poor performer should be moved to a different job if it is cheap.
    const poor = view.onPitch
      .filter((p) => !p.sentOff && p.position !== "GK" && p.minutesPlayed >= 30 &&
        p.form !== null &&
        p.form < POOR_FORM && !this.adjusted.has(p.id))
      .sort((a, b) => a.form! - b.form!)[0];

    const value = (p: Candidate, slot: PlayerPosition): number | null => {
      const rating = slot === "GK" && emergencyGoal ? p.ratings.GK ?? 10 : p.ratings[slot];
      if (rating === undefined) return null;
      let total = rating;
      if ("stamina" in p) {
        const stamina = p.stamina - (p.yellowCards > 0 ? 10 : 0);
        total -= Math.max(0, TIRED + 5 - stamina);
        if (p.form !== null) total += (p.form - 6) * 3;
        if (p.position !== slot) total -= MOVE_COST;
        if (p.id === poor?.id && (slot === p.position || slot === MIRROR[p.position])) total -= 8;
      }
      return total;
    };

    // Formation and personnel are judged together.
    const group = shape === "ATTACK" ? ATTACKING : DEFENSIVE;
    const pick = (players: Candidate[]) => {
      let best: (Lineup & { formation: string }) | null = null;
      for (const { name, slots } of view.formations) {
        const lineup = bestLineup(players, slots, value);
        if (!lineup) continue;
        const fit = shape === "BASE"
          ? (name === this.baseFormation ? 12 : 0)
          : 8 * slots.filter((s) => group.includes(s)).length;
        const total = lineup.value + fit + (name === view.formation ? 3 : 0);
        if (!best || total > best.value) {
          best = { value: total, positions: lineup.positions, formation: name };
        }
      }
      return best;
    };

    let players = active;
    let lineup = pick(players);
    const subs: Sub[] = [];

    // Why would this player come off? null means he stays.
    const reason = (p: Candidate): SubReason | null => {
      if (!("stamina" in p)) return null; // only just picked to come on
      if (!emergencyGoal && !players.some((q) => q.naturalPosition === "GK")) return "FORCED";
      const stamina = p.stamina - (p.yellowCards > 0 ? 10 : 0);
      const limit = p.form !== null && p.form >= IN_FORM ? EXHAUSTED : TIRED;
      if (view.minute >= 55 && stamina < limit) return "FATIGUE";
      if (p.id === poor?.id) return "POOR_FORM";
      const from = shape === "ATTACK" ? DEFENSIVE : ATTACKING;
      return shape !== "BASE" && view.minute >= 60 && this.situationalSubs < 2 &&
        from.includes(p.position) && (p.form ?? 6) < IN_FORM ? "SHAPE" : null;
    };

    while (subs.length < Math.min(MAX_SUBS_PER_STOPPAGE, view.subsLeft)) {
      let best: {
        gain: number;
        out: SquadView;
        on: BenchView;
        lineup: NonNullable<ReturnType<typeof pick>>;
        reason: SubReason;
        priority: number;
      } | undefined;
      for (const out of players) {
        if (!("stamina" in out)) continue;
        const why = reason(out);
        if (!why) continue;
        for (const on of bench) {
          if (subs.some((s) => s.onId === on.id)) continue;
          const to = shape === "ATTACK" ? ATTACKING : DEFENSIVE;
          if (why === "SHAPE" && !to.includes(on.naturalPosition)) continue;
          if (why === "FORCED" && on.naturalPosition !== "GK") continue;
          const next = players.map((p) => (p.id === out.id ? on : p));
          // The whole XI is re-picked, so others can move to make room for him.
          const result = pick(next);
          if (!result) continue;
          const gain = result.value - (lineup?.value ?? -Infinity);
          const needed =
            why === "FORCED" ? -Infinity
            : why === "SHAPE" ? -3
            : MIN_NEEDED_GAIN;
          const priority = why === "FORCED" ? 2 : why === "SHAPE" ? 0 : 1;
          if (
            gain >= needed &&
            (priority > (best?.priority ?? -1) ||
              (priority === best?.priority && gain > (best?.gain ?? -Infinity)))
          ) {
            best = { gain, out, on, lineup: result, reason: why, priority };
          }
        }
      }
      if (!best) break; // nobody suitable: the tired player stays on

      const { out, on, reason: subReason } = best;
      players = players.map((p) => (p.id === out.id ? on : p));
      lineup = best.lineup;
      subs.push({ offId: out.id, onId: on.id });
      if (subReason === "SHAPE") this.situationalSubs++;

      const reasonDetails =
        subReason === "FORCED" ? "no goalkeeper is available in the active XI"
        : subReason === "FATIGUE"
          ? `stamina=${out.stamina}, adjusted=${out.stamina - (out.yellowCards > 0 ? 10 : 0)}, threshold=${out.form !== null && out.form >= IN_FORM ? EXHAUSTED : TIRED}`
        : subReason === "POOR_FORM" ? `form=${out.form}, threshold=${POOR_FORM}`
        : `shape=${shape}, position=${out.position}, form=${out.form ?? "n/a"}`;
      debugLog(
        `[manager ${this.teamName}] minute=${view.minute} decision=SUBSTITUTE off=${out.name}(${out.id}) on=${on.name}(${on.id}) reason=${subReason}: ${reasonDetails}; gain=${best.gain.toFixed(1)}; formation=${view.formation}->${best.lineup.formation}`,
      );
    }

    if (!lineup) return [];
    const { positions, formation } = lineup;
    if (poor && (subs.some((s) => s.offId === poor.id) || positions[poor.id] !== poor.position)) {
      this.adjusted.add(poor.id);
    }
    const moved = view.onPitch.some(
      (p) => positions[p.id] !== undefined && positions[p.id] !== p.position);

    const changed = subs.length > 0 || moved || newRed || formation !== view.formation;
    if (!changed) return [];

    const reasons = [
      subs.length > 0 ? `${subs.length} substitution(s) selected` : "",
      moved ? "best-fit player positions" : "",
      formation !== view.formation ? "best-fit formation" : "",
      newRed ? "red-card reorganization" : "",
    ].filter(Boolean);
    debugLog(
      `[manager ${this.teamName}] minute=${view.minute} decision=MAKE_CHANGES formation=${view.formation}->${formation} reason=${reasons.join("; ")}`,
    );
    return [{ type: "MAKE_CHANGES", subs, formation, positions }];
  }
}