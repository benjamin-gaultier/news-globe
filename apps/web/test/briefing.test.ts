import { describe, expect, it } from 'vitest';
import type { TodayStory, WorldStory } from '@news-globe/shared';
import { notIn, staleStories, topStories } from '../src/lib/briefing';

const national = (unit: string, clusterId: string, outlets: number): TodayStory => ({
  unit,
  clusterId,
  title: `${unit} ${clusterId}`,
  url: `https://example.com/${clusterId}`,
  source: 'Outlet',
  language: 'en',
  imageUrl: null,
  outlets,
  rank: 1,
  firstSeen: '2026-10-08T08:00:00Z',
  state: null,
});

/** A cross-border story: each country's cluster id and outlets, as `code/clusterId outlets`. */
const across = (id: string, ...countries: string[]): WorldStory => ({
  id,
  names: [],
  countries: countries.map((c) => {
    const [code, clusterId, outlets] = c.split(/[/ ]/) as [string, string, string];
    return { code, clusterId, title: id, url: 'https://example.com', outletCount24h: Number(outlets) };
  }),
  latestPublishedAt: '2026-10-08T08:00:00Z',
});

describe('topStories', () => {
  it('ranks national and cross-border stories together by outlets across their countries, then by countries', () => {
    const top = topStories(
      [national('DE', 'd1', 6), national('GB', 'g1', 3)],
      [across('w1', 'GR/gr1 7', 'CY/cy1 3'), across('w2', 'NO/no1 2', 'DK/dk1 1')],
    );
    expect(top.map((b) => [b.key, b.outlets])).toEqual([
      ['w1', 10],
      ['DE/d1', 6],
      ['w2', 3],
      ['GB/g1', 3],
    ]);
  });

  it('ranks by coverage, each country’s share of its own press, when the files have it', () => {
    const nl = { ...national('NL', 'n1', 4), coverage: 0.375 };
    const lt = { ...national('LT', 'l1', 3), coverage: 0.667 };
    const w = across('w1', 'NO/no1 2', 'DK/dk1 2');
    w.countries = w.countries.map((c) => ({ ...c, coverage: 0.25 }));
    const top = topStories([nl, lt], [w]);
    // w1: 0.25 in each of its two countries, plus 0.25 for the second country.
    expect(top.map((b) => [b.key, b.coverage])).toEqual([
      ['w1', 0.75],
      ['LT/l1', 0.667],
      ['NL/n1', 0.375],
    ]);
  });

  it('keeps Today’s order for equal coverage instead of favouring more outlets', () => {
    // 2 of 2 and 6 of 8 both score 0.667: LT's comes first in Today's list (its #1 against NL's #2).
    const lt = { ...national('LT', 'l1', 2), coverage: 0.667 };
    const nl = { ...national('NL', 'n2', 6), coverage: 0.667, rank: 2 };
    expect(topStories([lt, nl], []).map((b) => b.key)).toEqual(['LT/l1', 'NL/n2']);
  });

  it('falls back to outlets when any story lacks coverage', () => {
    const top = topStories([{ ...national('LT', 'l1', 3), coverage: 0.667 }, national('NL', 'n1', 4)], []);
    expect(top.map((b) => b.key)).toEqual(['NL/n1', 'LT/l1']);
  });

  it('folds a national story into the cross-border story it belongs to', () => {
    const fr = { ...national('FR', 'f1', 5), imageUrl: 'https://example.com/f1.jpg', state: 'rising' as const };
    const top = topStories([fr], [across('w1', 'BE/b1 2', 'FR/f1 5')]);
    expect(top).toHaveLength(1);
    expect(top[0]).toMatchObject({ key: 'w1', outlets: 7, imageUrl: fr.imageUrl, state: 'rising' });
    expect(top[0]!.countries.map((c) => c.code)).toEqual(['BE', 'FR']);
  });

  it('leaves out a cross-border story no outlet covered in the last 24 hours', () => {
    const top = topStories([national('DE', 'd1', 0)], [across('w1', 'UY/u1 0', 'CL/c1 0'), across('w2', 'FR/f1 1', 'BE/b1 0')]);
    expect(top.map((b) => [b.key, b.outlets])).toEqual([
      ['w2', 1],
      ['DE/d1', 0],
    ]);
  });

  it('leaves out the national stories of such a story too, rather than giving it a line per country', () => {
    const world = [across('w1', 'UY/u1 0', 'CL/c1 0'), across('w2', 'FR/f1 1')];
    const top = topStories([national('UY', 'u1', 0), national('CL', 'c1', 0), national('DE', 'd1', 2)], world);
    expect(top.map((b) => b.key)).toEqual(['DE/d1', 'w2']);
    const later = [national('CL', 'c1', 0), national('FR', 'f1', 1), national('FR', 'f2', 1)];
    expect(notIn(top, later, staleStories(world)).map((s) => s.clusterId)).toEqual(['f2']);
  });

  it('leaves out countries the app doesn’t know', () => {
    const top = topStories([], [across('w1', 'ZZ/z1 4', 'FR/f1 1'), across('w2', 'ZZ/z2 9')]);
    expect(top.map((b) => [b.key, b.countries.map((c) => c.code), b.outlets])).toEqual([['w1', ['FR'], 1]]);
  });
});

describe('notIn', () => {
  it('keeps only the stories not already in the briefing', () => {
    const top = topStories([national('DE', 'd1', 6)], [across('w1', 'FR/f1 2', 'BE/b1 1')]);
    const later = [national('DE', 'd1', 6), national('FR', 'f1', 2), national('FR', 'f2', 2)];
    expect(notIn(top, later).map((s) => s.clusterId)).toEqual(['f2']);
  });
});
