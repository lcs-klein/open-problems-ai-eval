import { Hono } from 'hono';
import type { NotificationsResponse } from '@opae/core';
import type { AppEnv } from '../env';
import { requireAuth } from '../middleware/auth';
import { mapNotification, type NotificationRow } from '../services/mappers';

export const notificationsRoutes = new Hono<AppEnv>();

notificationsRoutes.use('*', requireAuth);

notificationsRoutes.get('/', async (c) => {
  const user = c.get('user')!;
  const [unreadRes, rowsRes] = await c.env.DB.batch([
    c.env.DB.prepare(
      'SELECT COUNT(*) AS cnt FROM user_notifications WHERE user_id = ? AND is_read = 0'
    ).bind(user.id),
    c.env.DB.prepare(
      `SELECT id, user_id, kind, title, body, proposal_id, review_id,
              actor_name, metadata_json, is_read, read_at, created_at
       FROM user_notifications
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 60`
    ).bind(user.id),
  ]);

  const unreadCount = Number(
    ((unreadRes.results || [])[0] as { cnt?: number } | undefined)?.cnt ?? 0
  );
  const notifications = ((rowsRes.results || []) as unknown as NotificationRow[]).map(
    mapNotification
  );

  c.header('Cache-Control', 'no-store');
  const response: NotificationsResponse = {
    unread_count: unreadCount,
    notifications,
  };
  return c.json(response);
});

notificationsRoutes.post('/:id/read', async (c) => {
  const user = c.get('user')!;
  const id = c.req.param('id');
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    `UPDATE user_notifications
     SET is_read = 1, read_at = COALESCE(read_at, ?)
     WHERE id = ? AND user_id = ?`
  )
    .bind(now, id, user.id)
    .run();

  return c.json({ ok: true, id });
});

notificationsRoutes.post('/read-all', async (c) => {
  const user = c.get('user')!;
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    `UPDATE user_notifications
     SET is_read = 1, read_at = COALESCE(read_at, ?)
     WHERE user_id = ? AND is_read = 0`
  )
    .bind(now, user.id)
    .run();

  return c.json({ ok: true });
});
