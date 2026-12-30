export interface RoundRobinFixture<T> {
  home: T;
  away: T;
}

export function createRoundRobinMatchdays<T>(
  teams: readonly T[],
  legs: 1 | 2,
  random: () => number,
): RoundRobinFixture<T>[][] {
  if (teams.length < 2) return [];

  const rotating: (T | null)[] = [...teams];
  for (let index = rotating.length - 1; index > 0; index--) {
    const swapIndex = Math.floor(random() * (index + 1));
    [rotating[index], rotating[swapIndex]!] = [
      rotating[swapIndex]!,
      rotating[index]!,
    ];
  }
  if (rotating.length % 2 !== 0) rotating.push(null);

  const firstLeg: RoundRobinFixture<T>[][] = [];
  const rounds = rotating.length - 1;
  const gamesPerRound = rotating.length / 2;
  for (let round = 0; round < rounds; round++) {
    const fixtures: RoundRobinFixture<T>[] = [];
    for (let game = 0; game < gamesPerRound; game++) {
      const first = rotating[game]!;
      const second = rotating[rotating.length - 1 - game]!;
      if (first === null || second === null) continue;

      const home = (round + game) % 2 === 0 ? first : second;
      const away = home === first ? second : first;
      fixtures.push({ home, away });
    }
    firstLeg.push(fixtures);
    rotating.splice(1, 0, rotating.pop()!);
  }

  if (legs === 1) return firstLeg;
  return [
    ...firstLeg,
    ...firstLeg.map((round) =>
      round.map(({ home, away }) => ({ home: away, away: home })),
    ),
  ];
}
