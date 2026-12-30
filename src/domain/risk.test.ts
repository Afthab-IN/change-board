import { describe, expect, it } from 'vitest';
import {
  bandForScore,
  DEFAULT_ANSWERS,
  MAX_SCORE,
  QUESTIONS,
  reachForSiteCount,
  scoreRisk,
  type RiskInput,
} from './risk';

const base: RiskInput = { ...DEFAULT_ANSWERS, reach: 'one', userImpact: 'none' };

describe('risk score', () => {
  it('scores the safest answers zero and the worst answers the maximum', () => {
    expect(scoreRisk(base).score).toBe(0);
    expect(scoreRisk(base).band).toBe('low');
    const worst: RiskInput = {
      reach: 'all',
      downtime: 'gt60',
      userImpact: 'clinic_hours',
      complexity: 'complex',
      testing: 'none',
      backout: 'hard',
      history: 'first',
      security: 'yes',
      phi: 'yes',
    };
    expect(MAX_SCORE).toBe(41);
    expect(scoreRisk(worst).score).toBe(41);
    expect(scoreRisk(worst).band).toBe('high');
  });

  it('shows one line per question whose points add up to the score', () => {
    const r = scoreRisk({ ...base, reach: 'many', downtime: 'lt15', security: 'yes' });
    expect(r.lines).toHaveLength(QUESTIONS.length);
    expect(r.lines.reduce((s, l) => s + l.points, 0)).toBe(r.score);
    expect(r.score).toBe(4 + 3 + 3);
    expect(r.lines.find((l) => l.question.startsWith('How many sites'))).toMatchObject({
      answer: 'Four to eight sites',
      points: 4,
      max: 6,
      derived: true,
    });
  });

  it('puts the band boundaries at 10 and 20', () => {
    expect(bandForScore(9)).toBe('low');
    expect(bandForScore(10)).toBe('medium');
    expect(bandForScore(19)).toBe('medium');
    expect(bandForScore(20)).toBe('high');
  });

  it('weights each answer as published', () => {
    const points = (over: Partial<RiskInput>) => scoreRisk({ ...base, ...over }).score;
    expect(points({ downtime: 'gt60' })).toBe(9);
    expect(points({ backout: 'hard' })).toBe(5);
    expect(points({ testing: 'none' })).toBe(4);
    expect(points({ userImpact: 'after_hours' })).toBe(1);
    expect(points({ userImpact: 'clinic_hours' })).toBe(4);
    expect(points({ history: 'done_issues' })).toBe(2);
    expect(points({ phi: 'yes' })).toBe(3);
  });

  it('never lets a long clinical outage score low or medium', () => {
    const r = scoreRisk({ ...base, downtime: 'gt60' });
    expect(r.score).toBe(9);
    expect(r.scoreBand).toBe('low');
    expect(r.band).toBe('high');
    expect(r.floors.map((f) => f.id)).toEqual(['long-clinical-outage']);
  });

  it('makes untestable and hard to undo changes high risk', () => {
    const r = scoreRisk({ ...base, testing: 'none', backout: 'hard' });
    expect(r.score).toBe(9);
    expect(r.band).toBe('high');
  });

  it('raises a security change on patient data to at least medium', () => {
    expect(scoreRisk({ ...base, security: 'yes', phi: 'yes' }).band).toBe('medium');
    expect(scoreRisk({ ...base, security: 'yes' }).band).toBe('low');
  });

  it('raises clinical downtime in opening hours to at least medium', () => {
    expect(scoreRisk({ ...base, downtime: 'lt15', userImpact: 'clinic_hours' }).band).toBe('medium');
    expect(scoreRisk({ ...base, downtime: 'lt15', userImpact: 'after_hours' }).band).toBe('low');
  });

  it('only lists floor rules that actually raised the band', () => {
    const r = scoreRisk({
      ...base,
      reach: 'all',
      downtime: 'lt60',
      complexity: 'complex',
      security: 'yes',
      phi: 'yes',
    });
    expect(r.score).toBe(22);
    expect(r.floors).toEqual([]);
  });

  it('turns a site count into reach', () => {
    expect([1, 2, 3, 4, 8, 9, 10].map(reachForSiteCount)).toEqual([
      'one',
      'few',
      'few',
      'many',
      'many',
      'all',
      'all',
    ]);
  });

  it('rejects an answer that is not on the questionnaire', () => {
    expect(() => scoreRisk({ ...base, downtime: 'forever' as never })).toThrow(/No option forever/);
  });
});
