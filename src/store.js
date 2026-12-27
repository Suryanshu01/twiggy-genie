import { z } from 'zod'
import { check, parseProfile } from './catalog.js'
export const query = (db, sql, ...params) => db.prepare(sql).bind(...params)
export const one = (...args) => query(...args).first()
export const all = async (...args) => (await query(...args).all()).results
export const write = async (...args) => (await query(...args).run()).meta.changes
export const random = () =>
  crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '')
const bytes = (s) => new TextEncoder().encode(s)
const hex = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('')
export const hash = async (s) => hex(await crypto.subtle.digest('SHA-256', bytes(s)))
async function derive(password, salt) {
  // WebCrypto on edge runtimes caps each PBKDF2 invocation at 100k.
  let input = bytes(password)
  for (let i = 0; i < 6; i++) {
    const key = await crypto.subtle.importKey('raw', input, 'PBKDF2', false, ['deriveBits'])
    input = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: bytes(salt + '-' + i), iterations: 100000, hash: 'SHA-256' },
      key,
      256,
    )
  }
  return salt + '.' + hex(input)
}
const same = (a, b) => {
  let n = a.length ^ b.length
  for (let i = 0; i < a.length; i++) n |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return n === 0
}
const credentials = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(10).max(128),
})
export async function session(db, kind, body) {
  const trial = kind === 'eval/token'
  const { email, password } = trial ? {} : credentials.parse(body)
  let uid = crypto.randomUUID()
  if (kind === 'login') {
    const row = await one(db, 'SELECT id,password FROM accounts WHERE email=?', email)
    const candidate = await derive(password, row?.password.split('.')[0] || random())
    check(same(candidate, row?.password || '') && row, 'CREDENTIALS', 'Invalid email or password.', 401)
    uid = row.id
  } else {
    const profile = parseProfile(trial ? body : body.profile || {})
    const stored = trial ? null : await derive(password, random())
    check(
      await write(
        db,
        'INSERT OR IGNORE INTO accounts (id,email,password,profile) VALUES (?,?,?,?)',
        uid,
        email ?? null,
        stored,
        JSON.stringify(profile),
      ),
      'ACCOUNT',
      'Email already registered.',
    )
  }
  const token = random()
  await write(
    db,
    'INSERT INTO sessions VALUES (?,?,?)',
    await hash(token),
    uid,
    Date.now() + (trial ? 86400000 : 7 * 86400000),
  )
  return { token }
}
export async function authenticate(db, token) {
  check(/^[a-f0-9]{64}$/.test(token), 'AUTH', 'A Twiggy bearer token is required.', 401)
  const row = await one(
    db,
    'SELECT uid FROM sessions WHERE digest=? AND expires>?',
    await hash(token),
    Date.now(),
  )
  check(row, 'AUTH', 'Session expired. Sign in again.', 401)
  return row.uid
}
export async function load(db, uid) {
  const row = await one(
    db,
    'SELECT id,profile,cart,rev,phase,expires,ticket,turn,dialog,share_until,email FROM accounts WHERE id=?',
    uid,
  )
  check(row, 'AUTH', 'Unknown account.', 401)
  return {
    ...row,
    profile: JSON.parse(row.profile),
    cart: JSON.parse(row.cart),
    dialog: JSON.parse(row.dialog),
  }
}
export function changed(count) {
  check(count === 1, 'STALE', 'Your cart changed. Check it and request a fresh preview.')
}
export async function resetProfile(db, u, p) {
  const profile = parseProfile(p)
  changed(
    await write(
      db,
      "UPDATE accounts SET profile=?,rev=rev+1,cart='[]',share=NULL,share_until=NULL,ticket=NULL,phase=0,dialog='{}',turn=turn+1 WHERE id=? AND rev=?",
      JSON.stringify(profile),
      u.id,
      u.rev,
    ),
  )
  return profile
}
