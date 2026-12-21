import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { fallbackField } from '../src/nfl-field.ts';
import { nflService, type NflSource } from '../src/nfl-service.ts';

function fixture(t: TestContext) {
  const seed = { ...fallbackField(), projected: false };
  let pulls = 0, publications = 0;
  const source: NflSource = {
    fallbackField: () => seed,
    fetchField: async season => {
      assert.equal(season, seed.season);
      return { ...seed, asOf: seed.asOf + ++pulls };
    },
    fetchScores: async () => ({ games: [], stats: [] }),
    fetchWeek: async () => ({ games: [], stats: [], week: 15 }),
  };
  const service = nflService(source, () => seed.asOf, async () => { publications++; });
  t.after(() => service.close());
  return { service, source, seed, publications: () => publications };
}

test('commissioner requests share an in-flight provider pull without publishing to other leagues', async t => {
  const { service, seed, publications } = fixture(t);
  const [one, two] = await Promise.all([service.freshField(), service.freshField()]);
  assert.equal(one.asOf, seed.asOf + 1);
  assert.equal(two.asOf, one.asOf);
  assert.equal((await service.freshField()).asOf, seed.asOf + 2);
  assert.equal(service.field().asOf, seed.asOf);
  assert.equal(publications(), 0);
});

test('manual refresh refuses stale, incomplete and failed pulls, then retries the provider', async t => {
  const { service, source, seed } = fixture(t);
  const recover = source.fetchField;
  for (const change of [
    { projected: true }, { season: seed.season - 1 }, { asOf: seed.asOf - 1 },
    { asOf: NaN }, { teams: seed.teams.slice(1) }, { players: [] },
  ]) {
    source.fetchField = async () => ({ ...seed, ...change });
    await assert.rejects(service.freshField(), /Invalid playoff field/);
  }
  source.fetchField = async () => { throw new Error('Provider offline'); };
  await assert.rejects(service.freshField(), /Provider offline/);
  source.fetchField = recover;
  assert.equal((await service.freshField()).asOf, seed.asOf + 1);
});
