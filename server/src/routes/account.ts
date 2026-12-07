import { Router } from 'express';
import { ctxOf, authOf } from '../types/request.js';
import { ah } from '../lib/async-handler.js';
import { validate, accountUpdateSchema, changePasswordSchema } from '../lib/validation.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { revokeAllSessions } from '../services/auth.js';
import { audit } from '../services/audit.js';
import { UnauthorizedError } from '../lib/errors.js';
import { mePayload } from './auth.js';

export function accountRouter(): Router {
  const router = Router();

  router.get(
    '/',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      res.json(await mePayload(ctx, authOf(req)));
    }),
  );

  router.patch(
    '/',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const input = validate(accountUpdateSchema, req.body);
      if (input.accountName && auth.user.role === 'member') {
        throw new UnauthorizedError('Only owners and admins can rename the workspace');
      }
      await ctx.db.transaction(async (tx) => {
        if (input.name) {
          await tx.query('update users set name = $2, updated_at = now() where id = $1', [auth.user.id, input.name]);
        }
        if (input.accountName) {
          await tx.query('update accounts set name = $2, updated_at = now() where id = $1', [
            auth.account.id,
            input.accountName,
          ]);
        }
      });
      await audit(ctx.db, {
        accountId: auth.account.id,
        userId: auth.user.id,
        action: 'account.updated',
        targetType: 'account',
        targetId: auth.account.id,
        metadata: { fields: Object.keys(input) },
        ip: req.ip,
      });
      res.json(await mePayload(ctx, auth));
    }),
  );

  router.post(
    '/password',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const input = validate(changePasswordSchema, req.body);
      const user = await ctx.db.one<{ password_hash: string }>('select password_hash from users where id = $1', [
        auth.user.id,
      ]);
      if (!user || !(await verifyPassword(input.currentPassword, user.password_hash))) {
        throw new UnauthorizedError('Current password is incorrect');
      }
      const passwordHash = await hashPassword(input.newPassword);
      await ctx.db.query('update users set password_hash = $2, updated_at = now() where id = $1', [
        auth.user.id,
        passwordHash,
      ]);
      await revokeAllSessions(ctx.db, auth.user.id, auth.sessionId);
      await audit(ctx.db, {
        accountId: auth.account.id,
        userId: auth.user.id,
        action: 'user.password_changed',
        targetType: 'user',
        targetId: auth.user.id,
        ip: req.ip,
      });
      res.json({ changed: true });
    }),
  );

  router.get(
    '/audit-logs',
    ah(async (req, res) => {
      const ctx = ctxOf(req);
      const auth = authOf(req);
      const rows = await ctx.db.query<{
        id: string;
        action: string;
        target_type: string | null;
        target_id: string | null;
        metadata: Record<string, unknown>;
        ip: string | null;
        created_at: Date;
        user_name: string | null;
      }>(
        `select al.id, al.action, al.target_type, al.target_id, al.metadata, al.ip, al.created_at, u.name as user_name
         from audit_logs al left join users u on u.id = al.user_id
         where al.account_id = $1 order by al.created_at desc limit 100`,
        [auth.account.id],
      );
      res.json({
        logs: rows.rows.map((row) => ({
          id: row.id,
          action: row.action,
          targetType: row.target_type,
          targetId: row.target_id,
          metadata: row.metadata,
          ip: row.ip,
          userName: row.user_name,
          createdAt: row.created_at,
        })),
      });
    }),
  );

  return router;
}
