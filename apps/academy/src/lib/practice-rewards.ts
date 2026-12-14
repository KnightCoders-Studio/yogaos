import type { practiceAnalytics } from './practice-analytics';

type PracticeStats = ReturnType<typeof practiceAnalytics>;

const milestones = [
  { id: 'first-practice', title: 'First practice', description: 'Complete your first class', measure: 'days', target: 1 },
  { id: 'steady-start', title: 'Steady start', description: 'Practice on 5 different days', measure: 'days', target: 5 },
  { id: 'ten-days', title: 'Growing stronger', description: 'Practice on 10 different days', measure: 'days', target: 10 },
  { id: 'twenty-five-days', title: 'Practice habit', description: 'Practice on 25 different days', measure: 'days', target: 25 },
  { id: 'three-day-streak', title: 'Three-day streak', description: 'Complete classes on 3 days in a row', measure: 'streak', target: 3 },
] as const;

export function practiceRewards(stats: Pick<PracticeStats, 'attendedDays' | 'best'>) {
  return milestones.map(milestone => {
    const value = milestone.measure === 'days' ? stats.attendedDays : stats.best;
    return { ...milestone, value, earned: value >= milestone.target, remaining: Math.max(0, milestone.target - value) };
  });
}
