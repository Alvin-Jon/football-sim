import type {
  RefereeInstance,
  RefereePersonality,
} from "../types/match.types.js";

export class RefereeService {
  constructor(private readonly random: () => number = Math.random) {}

  create(matchId: string): RefereeInstance {
    const personalities: RefereePersonality[] = [
      "STRICT",
      "BALANCED",
      "LENIENT",
    ];
    const index = Math.min(
      personalities.length - 1,
      Math.floor(this.random() * personalities.length),
    );

    return {
      id: `referee-${matchId}`,
      personality: personalities[index]!,
    };
  }

  callsFoul(referee: RefereeInstance, hardTackle: boolean): boolean {
    const baseChance = hardTackle ? 0.3 : 0.15;
    return this.random() < baseChance * this.foulMultiplier(referee);
  }

  issueCard(
    referee: RefereeInstance,
    hardTackle: boolean,
    yellowCards: number,
  ): "YELLOW" | "SECOND_YELLOW" | "RED" | null {
    const multiplier = this.cardMultiplier(referee);
    const redChance = hardTackle ? 0.045 : 0.004;
    if (this.random() < redChance * multiplier) return "RED";

    const yellowChance = hardTackle ? 0.28 : 0.075;
    if (this.random() >= yellowChance * multiplier) return null;
    return yellowCards > 0 ? "SECOND_YELLOW" : "YELLOW";
  }

  private foulMultiplier(referee: RefereeInstance): number {
    switch (referee.personality) {
      case "STRICT":
        return 2.45;
      case "LENIENT":
        return 1;
      case "BALANCED":
        return 1.5;
    }
  }

  private cardMultiplier(referee: RefereeInstance): number {
    switch (referee.personality) {
      case "STRICT":
        return 1.5;
      case "LENIENT":
        return 0.6;
      case "BALANCED":
        return 1;
    }
  }
}
