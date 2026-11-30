export const rules = {
  stages: 10, initialArmy: 100, reinforcements:10, limits: {blue:200,red:400},
  enemyInitial: 30, enemyGrowth: 30, enemyDefection: .20,
  roadGateHeal: .10, springHeal: .50, springHurt: .10, correctBoost: .02, wrongPenalty: .03,
  minimumMultiplier: .70, maximumMultiplier: 1.05,
  enemyHitMultiplier: .85, enemyHpMultiplier: 1.20, kingHitInterval: .78,
  winGrowth: .05, maximumGrowth: 2, turnHealth: .50, immunity: 1.8,
  // Stage-indexed baselines for newly deployed enemies.
  enemyAttack: [20,20,19,18,17,16,15,15,15,14],
  enemyHealth: [74,84,76,70,66,63,58,60,62,64],
  enemyKingHealth: [73,78,83,88,93,98,103,112,113,94],
  finalKingAttack: 21,
  finalAllyKingHp: 245,
  ranks: [
    { name:'新兵', wins:0 },
    { name:'一般兵', wins:1 },
    { name:'熟練兵', wins:5 },
    { name:'精鋭兵', wins:10 },
    { name:'歴戦兵', wins:20 }
  ]
};

export const facilities = {
  village: { name: '村', icon: '◆', color: '#ffd780' },
  spring: { name: '回復の泉', icon: '✦', color: '#80e5ec' },
  training: { name: '訓練所', icon: '⚑', color: '#ffac77' },
  checkpoint: { name: '関所', icon: '▥', color: '#e0b7ff' }
};

export function rankFor(wins) {
  return rules.ranks.reduce((result,rank,i)=>wins>=rank.wins?i:result,0);
}

export function growthFor(wins) {
  return Math.min(rules.maximumGrowth,1+wins*rules.winGrowth);
}
