import assert from 'node:assert/strict';
import test from 'node:test';
import { pushInvitationPath } from '../src/leagueDirectory.ts';

test('Push signup returns to the exact private league preview on this origin', () => {
  const token = 'a_-'.repeat(14) + 'b';
  const link = new URL('https://league.example/#pushSignIn=' + token);
  assert.equal(pushInvitationPath(link), '/push#' + token);
  for (const path of [
    '/', '/#join=' + token, '/leagues.html#join=' + token, '/?recover#pushSignIn=' + token,
    '/#pushSignIn=' + token.slice(1), '/#pushSignIn=' + token + '&join=other',
    '/#pushSignIn=https://other.example', '/#pushSignIn=' + token + '%2F',
  ]) assert.equal(pushInvitationPath(new URL(path, link)), undefined);
});
