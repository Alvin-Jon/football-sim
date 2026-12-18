export class WorkRateService {
  private static clamp(value: number): number {
    return Math.max(1, Math.min(20, value));
  }

  static scaleTicks(baseTicks: number, workRate: number): number {
    const normalized = (this.clamp(workRate) - 10.5) / 9.5;
    return Math.max(1, Math.round(baseTicks * (1 - normalized * 0.3)));
  }

  static getTrackBackBias(workRate: number): number {
    return (this.clamp(workRate) - 10.5) * 0.8;
  }
}
