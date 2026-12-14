import { test } from 'node:test';
import assert from 'node:assert/strict';
import { practiceAnalytics } from '../src/lib/practice-analytics.ts';
import { practiceRewards } from '../src/lib/practice-rewards.ts';

const record = (sessionDate, trackingOutcome) => ({ sessionDate, trackingOutcome });

test('badges only count completed practice days, once per calendar day', () => {
  const stats = practiceAnalytics([
    record('2026-12-10', 'ATTEMPTED'),
    record('2026-12-10', 'ATTEMPTED'),
    record('2026-12-11', 'LEFT_EARLY'),
    record('2026-12-12', 'MISSED'),
    record('2026-12-13', 'CANCELLED'),
  ], '2026-12-13');
  const rewards = practiceRewards(stats);
  assert.equal(stats.attendedDays, 1);
  assert.equal(rewards.find(reward => reward.id === 'first-practice').earned, true);
  assert.equal(rewards.find(reward => reward.id === 'steady-start').earned, false);
});

test('a streak badge stays earned after the current streak ends', () => {
  const stats = practiceAnalytics([
    record('2026-12-01', 'ATTEMPTED'),
    record('2026-12-02', 'ATTEMPTED'),
    record('2026-12-03', 'ATTEMPTED'),
  ], '2026-12-13');
  const rewards = practiceRewards(stats);
  assert.equal(stats.current, 0);
  assert.equal(stats.best, 3);
  assert.equal(rewards.find(reward => reward.id === 'three-day-streak').earned, true);
});
