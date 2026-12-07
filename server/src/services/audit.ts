import type { Db } from '../db/index.js';
import { newId } from '../lib/ids.js';
import { logger } from '../lib/logger.js';

export interface AuditEntry {
  accountId: string;
  userId?: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  metadata?: Record<string, unknown>;
  ip?: string;
}

export async function audit(db: Db, entry: AuditEntry): Promise<void> {
  try {
    await db.query(
      `insert into audit_logs (id, account_id, user_id, action, target_type, target_id, metadata, ip)
       values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
      [
        newId(),
        entry.accountId,
        entry.userId ?? null,
        entry.action,
        entry.targetType ?? null,
        entry.targetId ?? null,
        JSON.stringify(entry.metadata ?? {}),
        entry.ip ?? null,
      ],
    );
  } catch (error) {
    // Auditing must never break the user-facing operation, but it must be visible in logs.
    logger.error('failed to write audit log', { action: entry.action, error: String(error) });
  }
}
