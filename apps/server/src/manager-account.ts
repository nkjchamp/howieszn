import { RequestError } from './validation.ts';

// These fields only travel between the sign-in service and the two storage adapters.
// A saved account belongs to one claimed spot, even when names repeat across leagues.
export interface ManagerAccount {
  league_id: string;
  manager_id: string;
  passkey_id: string | null;
  passkey_data: string | null;
  backup_hash: string | null;
}
export type AccountLookup = { passkeyId: string } | { backupHash: string };
export type AccountEdit =
  | { type: 'register'; id: string; data: string }
  | { type: 'backup'; hash: string }
  | { type: 'clear' };
export type AccountLogin =
  | { type: 'passkey'; id: string; previous: string; data: string }
  | { type: 'recover'; hash: string };

export function invalidLogin() {
  return new RequestError(401, 'ACCOUNT_UNAVAILABLE', 'We couldn’t verify this sign-in. Try another passkey or a current backup code.');
}

// Apply only after re-reading the manager under the league lock. Live session
// replacement, counter updates and consumption of a backup code commit together.
export function changeAccount(row: ManagerAccount, change: AccountEdit | AccountLogin) {
  switch (change.type) {
    case 'register': return { ...row, passkey_id: change.id, passkey_data: change.data };
    case 'backup': return { ...row, backup_hash: change.hash };
    case 'passkey':
      if (change.id !== row.passkey_id || change.previous !== row.passkey_data) throw invalidLogin();
      return { ...row, passkey_data: change.data };
    case 'recover':
      if (change.hash !== row.backup_hash) throw invalidLogin();
      // Recovery retires the lost device's passkey as well as the one-use code.
    case 'clear': return { ...row, passkey_id: null, passkey_data: null, backup_hash: null };
  }
}
