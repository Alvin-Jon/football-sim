import type { PlayerPosition } from "../football-simulation/types/player.types.js";
import { debugLog } from "../football-simulation/utils/debug-log.js";
import { bestLineup, type Lineup } from "./lineUp.js";
import {
  confidenceIn,
  dial,
  fitBonus,
  opinion,
  preference,
  type ManagerProfile,
  type Plan,
} from "./controllers/manager-profile.js";
import {
  ATTACKING,
  DEFENSIVE,
  type BenchView,
  type ManagerAction,
  type ManagerBrain,
  type ManagerView,
  type SquadView,
} from "./manager.service.js";

type Shape = "ATTACK" | "DEFEND" | "BASE";
type Candidate = SquadView | BenchView;
type Sub = { offId: string; onId: string };
type SubReason = "FORCED" | "FATIGUE" | "POOR_FORM" | "SHAPE";

const IN_FORM = 7.5;
const MOVE_COST = 4;
const MAX_SUBS_PER_STOPPAGE = 2;
const MIRROR: Partial<Record<PlayerPosition, PlayerPosition>> = {
  LB: "RB", RB: "LB", LW: "RW", RW: "LW", LAM: "RAM", RAM: "LAM",
};

export class RuleManager implements ManagerBrain {
  private reds = 0;
  private situationalSubs = 0;
  private readonly adjusted = new Set<string>();
  private standard?: number;

  constructor(
    private readonly profile: ManagerProfile,
    private readonly gamePlan: Plan,
    private readonly baseFormation: string,
    private readonly teamName = "Manager",
  ) {}

  private limits() {
    const profile = this.profile;
    const tired = dial(profile.rotation, 55, 75);
    const chase = dial(profile.risk, 75, 50);
    return {
      tired,
      exhausted: tired - 20,
      poorForm: dial(profile.patience, 6.3, 4.8),
      poorMinute: dial(profile.patience, 25, 55),
      minGain: dial(profile.loyalty, -2, 3),
      chase,
      allOut: chase + 15,
      protect: dial(profile.risk, 65, 88),
    };
  }

  async decide(view: ManagerView): Promise<ManagerAction[]> {
    this.standard ??=
      view.onPitch.reduce((sum, player) => sum + opinion(this.profile, player), 0) /
      view.onPitch.length;
    return [...this.tactics(view), ...this.changes(view)];
  }

  private trust(player: Candidate) {
    return confidenceIn(this.profile, player, this.standard!);
  }

  private tactics(view: ManagerView): ManagerAction[] {
    const { adaptability, risk } = this.profile;
    const { chase, allOut, protect } = this.limits();
    const margin = view.goalsFor - view.goalsAgainst;
    const { minute, opponent } = view;
    const wanted: Plan = { ...this.gamePlan };

    if (
      adaptability >= 10 &&
      (opponent.defensiveLine === "HIGH" ||
        opponent.defensiveLine === "VERY_HIGH")
    ) {
      wanted.style = "DIRECT";
    }

    const sittingDeep =
      opponent.defensiveLine === "DEEP" ||
      opponent.defensiveLine === "VERY_DEEP" ||
      opponent.pressing === "OWN_HALF";
    if (adaptability >= 7 && margin < 0 && sittingDeep) {
      wanted.pressing = "ALL_OVER_PITCH";
      wanted.defensiveLine = "HIGH";
    }
    if (
      margin === 0 &&
      minute >= 30 &&
      opponent.xg - view.xg >= dial(adaptability, 1.8, 0.5)
    ) {
      wanted.mentality = "DEFENSIVE";
    }

    if (margin < 0 && minute >= allOut) {
      Object.assign(wanted, {
        mentality: risk >= 7 ? "VERY_ATTACKING" : "ATTACKING",
        pressing: "ALL_OVER_PITCH",
        defensiveLine: "HIGH",
      });
    } else if (margin < 0 && minute >= chase) {
      wanted.mentality = "ATTACKING";
    } else if (margin > 0 && minute >= protect && risk < 17) {
      Object.assign(wanted, {
        mentality: risk <= 5 ? "VERY_DEFENSIVE" : "DEFENSIVE",
        defensiveLine: "DEEP",
      });
    }

    if (view.men < opponent.men) {
      Object.assign(wanted, {
        mentality: margin < 0 && minute >= chase ? "BALANCED" : "DEFENSIVE",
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
      ([key, value]) => view.tactics[key as keyof typeof view.tactics] !== value,
    );
    if (!changed) return [];
    debugLog(
      `[manager ${this.teamName}] minute=${minute} decision=SET_TACTICS tactics=${JSON.stringify(wanted)}`,
    );
    return [{ type: "SET_TACTICS", tactics: wanted }];
  }

  private shape(view: ManagerView): Shape {
    const { chase, protect } = this.limits();
    const margin = view.goalsFor - view.goalsAgainst;
    if (margin < 0 && view.minute >= chase) return "ATTACK";
    if (view.men < view.opponent.men) return "DEFEND";
    if (view.men > view.opponent.men && margin <= 0) return "ATTACK";
    if (margin > 0 && view.minute >= protect && this.profile.risk < 17) {
      return "DEFEND";
    }
    return "BASE";
  }

  private changes(view: ManagerView): ManagerAction[] {
    if (!view.canSubstitute) return [];

    const limits = this.limits();
    const shape = this.shape(view);
    const active: Candidate[] = view.onPitch.filter((player) => !player.sentOff);
    const reds = view.onPitch.length - active.length;
    const newRed = reds !== this.reds;
    this.reds = reds;

    const bench = view.bench.filter((player) => player.available);
    const noKeeper = !active.some((player) => player.naturalPosition === "GK");
    const emergencyGoal =
      noKeeper &&
      (view.subsLeft === 0 ||
        !bench.some((player) => player.naturalPosition === "GK"));

    const poor =
      view.minute < limits.poorMinute
        ? undefined
        : view.onPitch
            .filter(
              (player) =>
                !player.sentOff &&
                player.position !== "GK" &&
                player.minutesPlayed >= 30 &&
                player.form !== null &&
                player.form < limits.poorForm - this.trust(player) &&
                !this.adjusted.has(player.id),
            )
            .sort((a, b) => a.form! - b.form!)[0];

    const value = (player: Candidate, slot: PlayerPosition): number | null => {
      const rating =
        slot === "GK" && emergencyGoal
          ? player.ratings.GK ?? 10
          : player.ratings[slot];
      if (rating === undefined) return null;

      let total =
        rating + fitBonus(this.profile, player) + this.trust(player) * 4;
      if ("stamina" in player) {
        const stamina = player.stamina - (player.yellowCards > 0 ? 10 : 0);
        total -= Math.max(0, limits.tired + 5 - stamina);
        if (player.form !== null) {
          total +=
            (player.form - 6) * dial(this.profile.patience, 4, 2);
        }
        if (player.position !== slot) total -= MOVE_COST;
        if (
          player.id === poor?.id &&
          (slot === player.position || slot === MIRROR[player.position])
        ) {
          total -= 8;
        }
      }
      return total;
    };

    const group = shape === "ATTACK" ? ATTACKING : DEFENSIVE;
    const flexibility = dial(this.profile.adaptability, 0, 1);
    const pick = (players: Candidate[]) => {
      let best: (Lineup & { formation: string }) | null = null;
      for (const { name, slots } of view.formations) {
        const lineup = bestLineup(players, slots, value);
        if (!lineup) continue;

        let fit: number;
        if (shape === "BASE") {
          fit = name === this.baseFormation ? 12 : 0;
        } else {
          const preferred =
            shape === "ATTACK"
              ? this.profile.formations.attack
              : this.profile.formations.defend;
          fit =
            8 * flexibility * slots.filter((slot) => group.includes(slot)).length +
            preference(preferred, name) * (1 - flexibility) * 1.5;
        }

        const total =
          lineup.value + fit + (name === view.formation ? 3 : 0);
        if (!best || total > best.value) {
          best = {
            value: total,
            positions: lineup.positions,
            formation: name,
          };
        }
      }
      return best;
    };

    let players = active;
    let lineup = pick(players);
    const subs: Sub[] = [];

    const reason = (player: Candidate): SubReason | null => {
      if (!("stamina" in player)) return null;
      if (
        !emergencyGoal &&
        !players.some((candidate) => candidate.naturalPosition === "GK")
      ) {
        return "FORCED";
      }
      const stamina = player.stamina - (player.yellowCards > 0 ? 10 : 0);
      const limit =
        player.form !== null && player.form >= IN_FORM
          ? limits.exhausted
          : limits.tired;
      if (view.minute >= 55 && stamina < limit) return "FATIGUE";
      if (player.id === poor?.id) return "POOR_FORM";
      const from = shape === "ATTACK" ? DEFENSIVE : ATTACKING;
      return shape !== "BASE" &&
        view.minute >= limits.chase - 5 &&
        this.situationalSubs < 2 &&
        from.includes(player.position) &&
        (player.form ?? 6) < IN_FORM
        ? "SHAPE"
        : null;
    };

    while (subs.length < Math.min(MAX_SUBS_PER_STOPPAGE, view.subsLeft)) {
      let best:
        | {
            gain: number;
            out: SquadView;
            on: BenchView;
            lineup: NonNullable<ReturnType<typeof pick>>;
            reason: SubReason;
            priority: number;
          }
        | undefined;

      for (const out of players) {
        if (!("stamina" in out)) continue;
        const why = reason(out);
        if (!why) continue;

        for (const on of bench) {
          if (subs.some((sub) => sub.onId === on.id)) continue;
          const to = shape === "ATTACK" ? ATTACKING : DEFENSIVE;
          if (why === "SHAPE" && !to.includes(on.naturalPosition)) continue;
          if (why === "FORCED" && on.naturalPosition !== "GK") continue;

          const next = players.map((player) =>
            player.id === out.id ? on : player,
          );
          const result = pick(next);
          if (!result) continue;
          const gain = result.value - (lineup?.value ?? -Infinity);
          const needed =
            why === "FORCED"
              ? -Infinity
              : why === "SHAPE"
                ? -3
                : limits.minGain;
          const priority = why === "FORCED" ? 2 : why === "SHAPE" ? 0 : 1;
          if (
            gain >= needed &&
            (priority > (best?.priority ?? -1) ||
              (priority === best?.priority && gain > (best?.gain ?? -Infinity)))
          ) {
            best = {
              gain,
              out,
              on,
              lineup: result,
              reason: why,
              priority,
            };
          }
        }
      }
      if (!best) break;

      const { out, on } = best;
      players = players.map((player) => (player.id === out.id ? on : player));
      lineup = best.lineup;
      subs.push({ offId: out.id, onId: on.id });
      if (best.reason === "SHAPE") this.situationalSubs++;
      debugLog(
        `[manager ${this.teamName}] minute=${view.minute} decision=SUBSTITUTE off=${out.name} on=${on.name} reason=${best.reason} stamina=${out.stamina} form=${out.form ?? "n/a"} confidence=${this.trust(out).toFixed(2)} gain=${best.gain.toFixed(1)}`,
      );
    }

    if (!lineup) return [];
    const { positions, formation } = lineup;
    if (
      poor &&
      (subs.some((sub) => sub.offId === poor.id) ||
        positions[poor.id] !== poor.position)
    ) {
      this.adjusted.add(poor.id);
    }
    const moved = view.onPitch.some(
      (player) =>
        positions[player.id] !== undefined &&
        positions[player.id] !== player.position,
    );
    if (
      !subs.length &&
      !moved &&
      !newRed &&
      formation === view.formation
    ) {
      return [];
    }

    debugLog(
      `[manager ${this.teamName}] minute=${view.minute} decision=MAKE_CHANGES formation=${view.formation}->${formation}`,
    );
    return [{ type: "MAKE_CHANGES", subs, formation, positions }];
  }
}
