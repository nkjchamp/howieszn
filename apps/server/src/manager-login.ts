import { createHash, randomBytes } from 'node:crypto';
import {
  generateAuthenticationOptions, generateRegistrationOptions,
  verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import type { Room } from './league-rooms.ts';
import type { Viewer } from './access.ts';
import type { LeagueStorage } from './storage.ts';
import { invalidLogin, type AccountEdit, type AccountLogin } from './manager-account.ts';
import { RequestError } from './validation.ts';
import { VIEWER_ID } from './store.ts';

type Ceremony = { origin: string; challenge: string; until: number; session?: string; handle?: string };
type KeyData = { publicKey: string; counter: number; handle: string };
const backupHash = (code: string) => createHash('sha256').update('howieszn:backup:' + code).digest('hex');
const invalid = () => new RequestError(400, 'ACCOUNT_REQUEST', 'Open your account and try again.');

function fields(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw invalid();
  return body as Record<string, unknown>;
}

export function managerLogin(root: LeagueStorage, now: () => number) {
  // Only challenges are transient. A restart cancels an unfinished prompt.
  const prompts = new Map<string, Ceremony>();
  function begin(options: { challenge: string }, origin: string, session?: string, handle?: string) {
    const flow = randomBytes(24).toString('base64url');
    for (const [id, value] of prompts) {
      if (value.until > now() && prompts.size < 1000) break;
      prompts.delete(id);
    }
    prompts.set(flow, { challenge: options.challenge, until: now() + 120_000, origin, session, handle });
    return { flow, options };
  }
  function consume(flow: unknown, origin: string, session?: string) {
    const prompt = typeof flow === 'string' && prompts.get(flow);
    if (!prompt || prompt.session !== session || prompt.origin !== origin || prompt.until <= now()) {
      throw new RequestError(400, 'PROMPT_EXPIRED', 'This passkey request expired. Please try again.');
    }
    prompts.delete(flow as string);
    return { expectedChallenge: prompt.challenge, expectedOrigin: origin, expectedRPID: new URL(origin).hostname,
      requireUserVerification: true, handle: prompt.handle };
  }

  async function account(room: Room, viewer: Viewer, origin: string, body: unknown) {
    const { sessionHash, id } = viewer;
    if (!sessionHash || id === VIEWER_ID || !room.store.managerAccount) {
      throw new RequestError(403, 'MANAGER_ONLY', 'Sign in with your manager invitation first.');
    }
    const { action, flow, credential } = fields(body);
    let edit: AccountEdit | undefined;
    let code: string | undefined;
    if (action === 'register') {
      const state = await room.store.load();
      const manager = state.managers.find(m => m.id === id);
      if (state.fixture || !manager) throw invalid();
      const label = manager.name + ' · ' + state.name;
      const options = await generateRegistrationOptions({
        rpName: 'Howieszn', rpID: new URL(origin).hostname, userName: label, userDisplayName: label,
        authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
      });
      return begin(options, origin, sessionHash, options.user.id);
    }
    if (action === 'save') {
      const { handle, ...expected } = consume(flow, origin, sessionHash);
      const result = await verifyRegistrationResponse({
        ...expected, response: credential as RegistrationResponseJSON,
      }).catch(() => null);
      if (!result?.verified || !handle) {
        throw new RequestError(400, 'INVALID_PASSKEY', 'Couldn’t verify the new passkey. Try again or save a backup code.');
      }
      const key = result.registrationInfo.credential;
      edit = { type: 'register', id: key.id, data: JSON.stringify({
        publicKey: Buffer.from(key.publicKey).toString('base64url'), counter: key.counter, handle,
      }) };
    } else if (action === 'backup') {
      const raw = randomBytes(16).toString('hex').toUpperCase();
      code = raw.match(/.{4}/g)!.join('-');
      edit = { type: 'backup', hash: backupHash(raw) };
    } else if (action === 'clear') edit = { type: 'clear' };
    else if (action !== 'status') throw invalid();
    // The store checks the live session again while committing every edit.
    const row = await room.store.managerAccount(id, sessionHash, edit);
    return { passkey: !!row.passkey_id, backup: !!row.backup_hash, ...(edit && { changed: true }), ...(code && { code }) };
  }

  async function returning(origin: string, body: unknown, requestedLeague?: string) {
    const { action, flow, credential, code } = fields(body);
    if (action === 'options') return { prompt: begin(await generateAuthenticationOptions({
      rpID: new URL(origin).hostname, userVerification: 'required',
    }), origin) };
    if (!root.lookupAccount) throw invalidLogin();
    if (action === 'recover') {
      const value = typeof code === 'string' ? code.replace(/[\s-]/g, '').toUpperCase() : '';
      if (!/^[A-F0-9]{32}$/.test(value)) throw invalidLogin();
      const hash = backupHash(value);
      const row = await root.lookupAccount({ backupHash: hash });
      if (!row || (requestedLeague && requestedLeague !== row.league_id)) throw invalidLogin();
      return { row, proof: { type: 'recover', hash } as AccountLogin };
    }
    if (action !== 'passkey') throw invalid();
    const expected = consume(flow, origin);
    const response = credential as AuthenticationResponseJSON;
    if (typeof response?.id !== 'string' || !/^[a-zA-Z0-9_-]{1,1400}$/.test(response.id)) throw invalidLogin();
    const row = await root.lookupAccount({ passkeyId: response.id });
    if (!row?.passkey_data || (requestedLeague && requestedLeague !== row.league_id)) throw invalidLogin();
    const key = JSON.parse(row.passkey_data) as KeyData;
    if (response.response?.userHandle !== key.handle) throw invalidLogin();
    const result = await verifyAuthenticationResponse({
      ...expected, response,
      credential: { id: response.id, publicKey: Buffer.from(key.publicKey, 'base64url'), counter: key.counter },
    }).catch(() => null);
    if (!result?.verified) throw invalidLogin();
    const proof: AccountLogin = { type: 'passkey', id: response.id, previous: row.passkey_data,
      data: JSON.stringify({ ...key, counter: result.authenticationInfo.newCounter }) };
    return { row, proof };
  }
  return { account, returning };
}
