import type { Db } from '../db/index.js';
import { newId, randomToken, sha256 } from '../lib/ids.js';
import type { Account, AuthContext, Plan, Session, User } from '../types/models.js';

export interface CreateSessionOptions {
  ip?: string | null;
  userAgent?: string | null;
  days: number;
}

export async function createSession(
  db: Db,
  userId: string,
  options: CreateSessionOptions,
): Promise<{ token: string; session: Session }> {
  const token = randomToken(32);
  const session: Session = {
    id: newId(),
    user_id: userId,
    token_hash: sha256(token),
    ip: options.ip ?? null,
    user_agent: options.userAgent?.slice(0, 500) ?? null,
    expires_at: new Date(Date.now() + options.days * 86_400_000),
    last_used_at: new Date(),
    created_at: new Date(),
  };
  await db.query(
    `insert into sessions (id, user_id, token_hash, ip, user_agent, expires_at)
     values ($1, $2, $3, $4, $5, $6)`,
    [session.id, userId, session.token_hash, session.ip, session.user_agent, session.expires_at],
  );
  return { token, session };
}

interface AuthRow {
  session_id: string;
  expires_at: Date;
  last_used_at: Date;
  user_id: string;
  email: string;
  user_name: string;
  role: 'owner' | 'admin' | 'member';
  email_verified_at: Date | null;
  account_id: string;
  account_name: string;
  slug: string;
  plan_id: string;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  subscription_status: string;
  current_period_end: Date | null;
  cancel_at_period_end: boolean;
  account_created_at: Date;
  account_updated_at: Date;
}

export async function resolveAuth(db: Db, token: string, sessionDays: number): Promise<AuthContext | null> {
  if (!token || token.length > 500) return null;
  const row = await db.one<AuthRow>(
    `select s.id as session_id, s.expires_at, s.last_used_at,
            u.id as user_id, u.email, u.name as user_name, u.role, u.email_verified_at, u.account_id,
            a.name as account_name, a.slug, a.plan_id, a.stripe_customer_id, a.stripe_subscription_id,
            a.subscription_status, a.current_period_end, a.cancel_at_period_end,
            a.created_at as account_created_at, a.updated_at as account_updated_at
     from sessions s
     join users u on u.id = s.user_id
     join accounts a on a.id = u.account_id
     where s.token_hash = $1 and s.expires_at > now()`,
    [sha256(token)],
  );
  if (!row) return null;

  const plan = await db.one<Plan>('select * from plans where id = $1', [row.plan_id]);
  if (!plan) return null;

  // Sliding expiration, written at most once an hour per session.
  if (new Date(row.last_used_at).getTime() < Date.now() - 3_600_000) {
    await db.query(
      'update sessions set last_used_at = now(), expires_at = $2 where id = $1',
      [row.session_id, new Date(Date.now() + sessionDays * 86_400_000)],
    );
  }

  const account: Account = {
    id: row.account_id,
    name: row.account_name,
    slug: row.slug,
    plan_id: row.plan_id,
    stripe_customer_id: row.stripe_customer_id,
    stripe_subscription_id: row.stripe_subscription_id,
    subscription_status: row.subscription_status,
    current_period_end: row.current_period_end,
    cancel_at_period_end: row.cancel_at_period_end,
    created_at: row.account_created_at,
    updated_at: row.account_updated_at,
  };

  return {
    sessionId: row.session_id,
    user: {
      id: row.user_id,
      email: row.email,
      name: row.user_name,
      role: row.role,
      emailVerifiedAt: row.email_verified_at,
      accountId: row.account_id,
    },
    account,
    plan,
  };
}

export async function revokeSession(db: Db, sessionId: string, userId: string): Promise<void> {
  await db.query('delete from sessions where id = $1 and user_id = $2', [sessionId, userId]);
}

export async function revokeAllSessions(db: Db, userId: string, exceptSessionId?: string): Promise<void> {
  if (exceptSessionId) {
    await db.query('delete from sessions where user_id = $1 and id <> $2', [userId, exceptSessionId]);
  } else {
    await db.query('delete from sessions where user_id = $1', [userId]);
  }
}

export async function issueEmailToken(
  db: Db,
  userId: string,
  kind: 'verify' | 'reset',
  ttlMinutes: number,
): Promise<string> {
  await db.query('update email_tokens set used_at = now() where user_id = $1 and kind = $2 and used_at is null', [
    userId,
    kind,
  ]);
  const token = randomToken(32);
  await db.query(
    `insert into email_tokens (id, user_id, kind, token_hash, expires_at)
     values ($1, $2, $3, $4, $5)`,
    [newId(), userId, kind, sha256(token), new Date(Date.now() + ttlMinutes * 60_000)],
  );
  return token;
}

export async function consumeEmailToken(db: Db, token: string, kind: 'verify' | 'reset'): Promise<string | null> {
  const row = await db.one<{ user_id: string }>(
    `update email_tokens set used_at = now()
     where token_hash = $1 and kind = $2 and used_at is null and expires_at > now()
     returning user_id`,
    [sha256(token), kind],
  );
  return row?.user_id ?? null;
}

export async function findUserByEmail(db: Db, email: string): Promise<User | null> {
  return db.one<User>('select * from users where email = $1', [email.trim().toLowerCase()]);
}
