'use client';

import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRecruitFlow } from '@/stores/recruitflow-store';
import { NOTIFICATIONS_KEY, type NotificationItem } from './use-notifications';

type NotificationsCache = { notifications: NotificationItem[]; unreadCount: number };

/**
 * Which cached data a teammate's action makes stale, by the notification's
 * metadata.eventType prefix. Refreshing these keeps boards and lists live
 * when someone else changes something.
 */
const STALE_DATA_BY_EVENT: Array<[prefix: string, queryKeys: string[]]> = [
  ['APPLICATION', ['applications', 'analytics']],
  ['NEW_APPLICATION', ['applications', 'analytics']],
  ['INTERVIEW', ['interviews', 'applications']],
  ['FEEDBACK', ['interviews', 'applications']],
  ['NEW_CANDIDATE', ['candidates', 'analytics']],
  ['CANDIDATE', ['candidates']],
  ['RESUME', ['candidates']],
  ['JOB', ['jobs', 'analytics']],
  ['MEMBER', ['team', 'organizations']],
  ['ORGANIZATION', ['organizations', 'settings']],
  ['ADMIN_EVENT', ['settings']],
];

function staleKeysFor(eventType: unknown): string[] {
  if (typeof eventType !== 'string') return [];
  const match = STALE_DATA_BY_EVENT.find(([prefix]) => eventType.startsWith(prefix));
  return match ? match[1] : [];
}

/**
 * Keeps notifications live over Server-Sent Events. Mount once, in the
 * dashboard shell.
 *
 * - New notifications appear in the bell and Notification Center instantly.
 * - Ones caused by someone else also show a toast and refresh affected data.
 * - The unread badge stays in sync across tabs and devices.
 * - The stream pauses while the tab is hidden and catches up when it returns.
 * The 60s polling in useNotifications remains as a fallback.
 */
export function useNotificationStream() {
  const queryClient = useQueryClient();
  const { isAuthenticated, currentUser, activeOrganization, pushToast } = useRecruitFlow();

  // Read the latest values inside long-lived event handlers without reconnecting.
  const latest = React.useRef({ userId: currentUser.id, pushToast });
  latest.current = { userId: currentUser.id, pushToast };

  React.useEffect(() => {
    if (!isAuthenticated || !activeOrganization.id || typeof EventSource === 'undefined') return;

    let source: EventSource | null = null;

    const patchCache = (update: (current: NotificationsCache) => NotificationsCache) => {
      queryClient.setQueryData<NotificationsCache>(NOTIFICATIONS_KEY, (current) =>
        current ? update(current) : current,
      );
    };

    const onReady = () => {
      // Catch up on anything created while disconnected (or before the first
      // connection), then rely on the stream.
      void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
    };

    const onNotification = (event: MessageEvent<string>) => {
      let item: NotificationItem & { metadata?: Record<string, unknown> | null };
      try {
        item = JSON.parse(event.data);
      } catch {
        return;
      }

      let isNew = false;
      patchCache((current) => {
        if (current.notifications.some((n) => n.id === item.id)) return current;
        isNew = true;
        return {
          notifications: [item, ...current.notifications],
          unreadCount: current.unreadCount + (item.isRead ? 0 : 1),
        };
      });
      if (!queryClient.getQueryData(NOTIFICATIONS_KEY)) isNew = true;

      const actorId = item.metadata?.actorId;
      const byTeammate = typeof actorId === 'string' && actorId !== latest.current.userId;
      if (isNew && byTeammate) {
        latest.current.pushToast(item.title, item.message, 'info');
        for (const key of staleKeysFor(item.metadata?.eventType)) {
          void queryClient.invalidateQueries({ queryKey: [key] });
        }
      }
    };

    const onUnread = (event: MessageEvent<string>) => {
      try {
        const { unreadCount } = JSON.parse(event.data) as { unreadCount: number };
        patchCache((current) =>
          current.unreadCount === unreadCount ? current : { ...current, unreadCount },
        );
      } catch {
        /* ignore malformed event */
      }
    };

    const open = () => {
      if (source) return;
      source = new EventSource('/api/v1/notifications/stream', { withCredentials: true });
      source.addEventListener('ready', onReady);
      source.addEventListener('notification', onNotification as EventListener);
      source.addEventListener('unread', onUnread as EventListener);
      // EventSource reconnects by itself after a stream ends or a network blip.
      // If the server refuses outright (e.g. signed out), it stops; the 60s
      // polling fallback and the session check take over from there.
    };

    const close = () => {
      source?.close();
      source = null;
    };

    const onVisibility = () => {
      if (document.hidden) close();
      else open();
    };

    if (!document.hidden) open();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      close();
    };
  }, [isAuthenticated, activeOrganization.id, queryClient]);
}
