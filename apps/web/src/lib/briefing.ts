import { COUNTRIES, lineCoverage, type CountryCode, type TodayStory, type WorldStory } from '@news-globe/shared';

/** A story in one country's top headlines: its cluster there, that country's headline, and its outlets there. */
export interface BriefCountry {
  code: CountryCode;
  clusterId: string;
  title: string;
  /** The headline's article, at its publisher. */
  url: string;
  /** BCP 47; absent from older index files. */
  language?: string;
  outlets: number;
  /** Share of the country's press on it, 0–1; absent from older files. */
  coverage?: number;
}

/** One line of the world briefing: a story and the countries whose top headlines carry it, best covered first. */
export interface Brief {
  key: string;
  countries: BriefCountry[];
  /** Outlets covering it, added up across its countries. */
  outlets: number;
  /** Each country's share of its press on it, added up, with a bonus per extra country (`lineCoverage`); null when a file predates it. */
  coverage: number | null;
  /** From Today's file, which lists national stories with their outlet, image and trend. */
  source: string | null;
  imageUrl: string | null;
  state: 'new' | 'rising' | null;
}

const storyKey = (code: string, clusterId: string) => `${code}/${clusterId}`;

/** A cross-border story none of whose outlets wrote in the last 24 hours (feeds that post rarely): it isn't news right now. */
const isStale = (story: WorldStory) => !story.countries.some((c) => COUNTRIES[c.code] && c.outletCount24h > 0);

/**
 * The national stories of the stale cross-border stories (`isStale`), as `notIn` keys: the briefing leaves
 * them out wherever they would show, rather than giving the story a line per country.
 */
export const staleStories = (world: readonly WorldStory[]): ReadonlySet<string> =>
  new Set(world.filter(isStale).flatMap((s) => s.countries.map((c) => storyKey(c.code, c.clusterId))));

/** The line's score from its countries' coverage (`lineCoverage`), or null when any of them lacks one. */
const coverageOf = (countries: readonly BriefCountry[]) =>
  countries.every((c) => c.coverage !== undefined) ? lineCoverage(countries.map((c) => c.coverage!)) : null;

/** A national story from Today's lists, as a line of its own. */
export const briefOf = (s: TodayStory): Brief => ({
  key: storyKey(s.unit, s.clusterId),
  countries: [
    { code: s.unit, clusterId: s.clusterId, title: s.title, url: s.url, language: s.language, outlets: s.outlets, coverage: s.coverage },
  ],
  outlets: s.outlets,
  coverage: s.coverage ?? null,
  source: s.source,
  imageUrl: s.imageUrl,
  state: s.state,
});

/**
 * The top stories worldwide right now: Today's most covered national stories and
 * the cross-border stories, one line per story. A national story that is also in
 * other countries' headlines joins its cross-border story. The most coverage
 * first (each country's share of its own press, added up, so a country with
 * more feeds doesn't win on numbers alone, and a bonus for each country beyond
 * the first: see `lineCoverage`), then most countries. With files
 * from before coverage, by outlets instead. A cross-border story no outlet has
 * covered in the last 24 hours (feeds that post rarely) is left out with its
 * national stories (`staleStories`): it isn't news right now.
 */
export function topStories(top: readonly TodayStory[], world: readonly WorldStory[]): Brief[] {
  const briefs: Brief[] = [];
  const byStory = new Map<string, Brief>();
  const stale = staleStories(world);
  for (const story of world) {
    if (isStale(story)) continue;
    const countries = story.countries
      .filter((c) => COUNTRIES[c.code])
      .map((c) => ({
        code: c.code,
        clusterId: c.clusterId,
        title: c.title,
        url: c.url,
        language: c.language,
        outlets: c.outletCount24h,
        coverage: c.coverage,
      }));
    const brief: Brief = {
      key: story.id,
      countries,
      outlets: countries.reduce((n, c) => n + c.outlets, 0),
      coverage: coverageOf(countries),
      source: null,
      imageUrl: null,
      state: null,
    };
    briefs.push(brief);
    for (const c of countries) byStory.set(storyKey(c.code, c.clusterId), brief);
  }
  for (const s of top) {
    if (stale.has(storyKey(s.unit, s.clusterId))) continue;
    const shared = byStory.get(storyKey(s.unit, s.clusterId));
    if (!shared) {
      briefs.push(briefOf(s));
      continue;
    }
    shared.imageUrl ??= s.imageUrl;
    shared.state ??= s.state;
  }
  // Ranked by coverage, equal lines keep Today's order (rank before outlets) rather than falling back to outlets,
  // which would favour bigger pools again. The sort is stable.
  const byCoverage = briefs.every((b) => b.coverage !== null);
  return briefs.sort((a, b) =>
    byCoverage
      ? b.coverage! - a.coverage! || b.countries.length - a.countries.length
      : b.outlets - a.outlets || b.countries.length - a.countries.length,
  );
}

/**
 * Today's stories that aren't already lines of `briefs`, so the briefing shows each story once,
 * nor in `left` (the keys of stories left out, from `staleStories`).
 */
export function notIn(briefs: readonly Brief[], stories: readonly TodayStory[], left: ReadonlySet<string> = new Set()): TodayStory[] {
  const shown = new Set(briefs.flatMap((b) => b.countries.map((c) => storyKey(c.code, c.clusterId))));
  return stories.filter((s) => !shown.has(storyKey(s.unit, s.clusterId)) && !left.has(storyKey(s.unit, s.clusterId)));
}
