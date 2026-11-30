export const rules = {
  stages: 10, initialArmy: 10, limits: {blue:50,red:400},
  enemyInitial: 30, enemyGrowth: 30, enemyDefection: .05,
  springHeal: .05, springHurt: .10, correctBoost: .01, wrongPenalty: .05,
  minimumMultiplier: .70, maximumMultiplier: 1.05,
  enemyHitMultiplier: .85, enemyHpMultiplier: 1.20, kingHitInterval: .78,
  rankGrowth: .50, turnHealth: .48, immunity: 1.8,
  ranks: [
    { name: '新兵', xp: 0, hp: 32, attack: 8, defense: 2 },
    { name: '兵士', xp: 2, hp: 40, attack: 11, defense: 3 },
    { name: '騎士', xp: 5, hp: 49, attack: 14, defense: 5 },
    { name: '近衛騎士', xp: 9, hp: 60, attack: 18, defense: 7 }
  ]
};

export const facilities = {
  village: { name: '村', icon: '◆', color: '#ffd780' },
  spring: { name: '回復の泉', icon: '✦', color: '#80e5ec' },
  training: { name: '訓練所', icon: '⚑', color: '#ffac77' },
  checkpoint: { name: '関所', icon: '▥', color: '#e0b7ff' }
};

export function rankStats(rank) {
  const base=rules.ranks[0], current=rules.ranks[rank];
  const scaled=stat=>base[stat]+(current[stat]-base[stat])*rules.rankGrowth;
  return {hp:scaled('hp'),attack:scaled('attack'),defense:scaled('defense'),xp:current.xp};
}
