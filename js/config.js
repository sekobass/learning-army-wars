export const rules = {
  stages: 10, initialArmy: 10, limit: 100, enemyInitial: 15, enemyGrowth: 10, villageDefense: .10,
  springHeal: .20, springHurt: .10, training: .05,
  turnHealth: .48, immunity: 1.8,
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
