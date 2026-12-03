/**
 * Change password (Settings → You → Sign-in). Checks the wiring that matters for safety:
 * only Admins and the Owner see it, the current password is verified before anything is
 * saved, and Apple-only accounts are told they have no password instead of seeing a form.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

const settings = read('app/settings.tsx');
const row = settings.indexOf("router.push('/change-password'");
assert.ok(row > 0, 'Settings links to the change-password screen');
const gate = settings.lastIndexOf("currentMember?.role === 'owner' || currentMember?.role === 'admin'", row);
assert.ok(gate > 0 && row - gate < 800, 'the row is only shown to the Owner and Admins (Sidekicks have no password)');

const repo = read('repositories/auth-repository.ts');
const start = repo.indexOf('async changePassword(');
const body = repo.slice(start, repo.indexOf('async createProfile(', start));
const verify = body.indexOf('signInWithPassword');
const save = body.indexOf('updateUser({ password: newPassword })');
assert.ok(verify > 0 && save > verify, 'the current password is checked before the new one is saved');
assert.match(body, /current password isn’t right/, 'a wrong current password gets its own message');
assert.match(body, /same_password/, 'reusing the old password gets a clear message');

const account = repo.slice(repo.indexOf('async passwordAccount('), start);
assert.match(account, /providers\.has\('email'\)/, 'only email accounts have a password');

const screen = read('app/change-password.tsx');
assert.match(screen, /No password to change/, 'Apple-only accounts see a note, not a form');
assert.match(screen, /checkNewPassword\(password, confirm\)/, 'same rules as sign-up and reset');
assert.match(screen, /forgotPassword\(account\.email\)/, 'a forgotten current password can still be reset');

const layout = read('app/_layout.tsx');
assert.match(layout, /name="change-password"/, 'route is registered');

console.log('change-password: ok');
