"use client";

import {
  AlertTriangle,
  Bell,
  Check,
  CheckCheck,
  CircleAlert,
  LoaderCircle,
  MapPin,
  RefreshCw,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./notification-center.module.css";

type NotificationItem = {
  id: string;
  type: string;
  event: string | null;
  trackingRequestId: string | null;
  severity: "INFO" | "SUCCESS" | "WARNING" | "ERROR";
  title: string;
  message: string;
  actionUrl: string | null;
  readAt: string | null;
  createdAt: string;
};

type NotificationResponse = {
  notifications: NotificationItem[];
  unreadCount: number;
};

type ApiEnvelope<T> =
  | { ok: true; data: T }
  | { ok: false; error: { message: string } };

function notificationAge(value: string): string {
  const delta = Math.max(0, Date.now() - new Date(value).getTime());
  if (delta < 60_000) return "Just now";
  if (delta < 3_600_000) return `${Math.floor(delta / 60_000)}m ago`;
  if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)}h ago`;
  return `${Math.floor(delta / 86_400_000)}d ago`;
}

function ItemIcon({ item }: { item: NotificationItem }) {
  if (item.severity === "ERROR") return <CircleAlert aria-hidden size={17} />;
  if (item.severity === "WARNING") {
    return <AlertTriangle aria-hidden size={17} />;
  }
  if (item.event) return <MapPin aria-hidden size={17} />;
  return <Bell aria-hidden size={17} />;
}

export function NotificationCenter() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [markingAll, setMarkingAll] = useState(false);
  const [markingId, setMarkingId] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  const loadNotifications = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const response = await fetch("/api/notifications?limit=20", {
        cache: "no-store",
      });
      const result = (await response.json()) as ApiEnvelope<NotificationResponse>;
      if (!response.ok || !result.ok) {
        throw new Error(
          result.ok
            ? "Notifications are temporarily unavailable."
            : result.error.message,
        );
      }
      setItems(result.data.notifications);
      setUnreadCount(result.data.unreadCount);
      setError("");
    } catch (loadError) {
      if (!quiet) {
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Notifications are temporarily unavailable.",
        );
      }
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initialLoad = window.setTimeout(() => {
      void loadNotifications();
    }, 0);
    const timer = window.setInterval(() => {
      void loadNotifications(true);
    }, 30_000);
    return () => {
      window.clearTimeout(initialLoad);
      window.clearInterval(timer);
    };
  }, [loadNotifications]);

  useEffect(() => {
    if (!open) return;
    const refresh = window.setTimeout(() => {
      void loadNotifications();
    }, 0);
    closeButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const handlePointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !containerRef.current?.contains(event.target)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      window.clearTimeout(refresh);
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [loadNotifications, open]);

  function closePopover(restoreFocus = true) {
    setOpen(false);
    if (restoreFocus) {
      window.requestAnimationFrame(() => triggerRef.current?.focus());
    }
  }

  async function markRead(item: NotificationItem) {
    if (item.readAt || markingId) {
      if (item.actionUrl) router.push(item.actionUrl);
      return;
    }
    setMarkingId(item.id);
    try {
      const response = await fetch(`/api/notifications/${item.id}/read`, {
        method: "PATCH",
      });
      const result = (await response.json()) as ApiEnvelope<{ readAt: string }>;
      if (!response.ok || !result.ok) {
        throw new Error(
          result.ok ? "Could not mark this notification read." : result.error.message,
        );
      }
      setItems((current) =>
        current.map((entry) =>
          entry.id === item.id
            ? { ...entry, readAt: result.data.readAt }
            : entry,
        ),
      );
      setUnreadCount((count) => Math.max(0, count - 1));
      if (item.actionUrl) router.push(item.actionUrl);
    } catch (markError) {
      setError(
        markError instanceof Error
          ? markError.message
          : "Could not mark this notification read.",
      );
    } finally {
      setMarkingId("");
    }
  }

  async function markAllRead() {
    if (unreadCount === 0 || markingAll) return;
    setMarkingAll(true);
    try {
      const response = await fetch("/api/notifications/read-all", {
        method: "PATCH",
      });
      const result = (await response.json()) as ApiEnvelope<{ readAt: string }>;
      if (!response.ok || !result.ok) {
        throw new Error(
          result.ok
            ? "Could not mark notifications read."
            : result.error.message,
        );
      }
      setItems((current) =>
        current.map((item) => ({ ...item, readAt: result.data.readAt })),
      );
      setUnreadCount(0);
      setError("");
    } catch (markError) {
      setError(
        markError instanceof Error
          ? markError.message
          : "Could not mark notifications read.",
      );
    } finally {
      setMarkingAll(false);
    }
  }

  return (
    <div className={styles.center} ref={containerRef}>
      <button
        aria-controls="notification-popover"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={
          unreadCount > 0
            ? `${unreadCount} unread notification${unreadCount === 1 ? "" : "s"}`
            : "Notifications"
        }
        className="icon-button notification-button"
        onClick={() => setOpen((current) => !current)}
        ref={triggerRef}
        type="button"
      >
        <Bell aria-hidden size={19} />
        {unreadCount > 0 && (
          <span className={styles.badge} aria-hidden>
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>
      <span className={styles.srOnly} aria-live="polite">
        {unreadCount} unread notifications
      </span>

      {open && (
        <section
          aria-labelledby="notification-heading"
          className={styles.popover}
          id="notification-popover"
          role="dialog"
        >
          <header className={styles.header}>
            <div>
              <span className={styles.eyebrow}>OPERATIONS</span>
              <h2 id="notification-heading">Notifications</h2>
            </div>
            <button
              aria-label="Close notifications"
              className={styles.iconButton}
              onClick={() => closePopover()}
              ref={closeButtonRef}
              type="button"
            >
              <X aria-hidden size={18} />
            </button>
          </header>

          <div className={styles.toolbar}>
            <span>
              {unreadCount === 0
                ? "You’re caught up"
                : `${unreadCount} unread`}
            </span>
            <button
              disabled={markingAll || unreadCount === 0}
              onClick={() => void markAllRead()}
              type="button"
            >
              {markingAll ? (
                <LoaderCircle
                  aria-hidden
                  className={styles.spinner}
                  size={15}
                />
              ) : (
                <CheckCheck aria-hidden size={15} />
              )}
              Mark all read
            </button>
          </div>

          {loading ? (
            <div className={styles.state} role="status">
              <LoaderCircle
                aria-hidden
                className={styles.spinner}
                size={22}
              />
              <strong>Loading notifications</strong>
              <span>Checking the latest tracking activity…</span>
            </div>
          ) : error ? (
            <div className={`${styles.state} ${styles.error}`} role="alert">
              <CircleAlert aria-hidden size={22} />
              <strong>Notifications could not load</strong>
              <span>{error}</span>
              <button onClick={() => void loadNotifications()} type="button">
                <RefreshCw aria-hidden size={15} />
                Try again
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className={styles.state}>
              <Check aria-hidden size={22} />
              <strong>No notifications yet</strong>
              <span>Tracking activity and request alerts will appear here.</span>
            </div>
          ) : (
            <ul className={styles.list}>
              {items.map((item) => (
                <li
                  className={item.readAt ? styles.read : styles.unread}
                  key={item.id}
                >
                  <button
                    aria-label={`${item.title}. ${item.readAt ? "Read" : "Unread"}`}
                    disabled={markingId === item.id}
                    onClick={() => void markRead(item)}
                    type="button"
                  >
                    <span
                      className={`${styles.itemIcon} ${styles[item.severity.toLowerCase()]}`}
                    >
                      <ItemIcon item={item} />
                    </span>
                    <span className={styles.copy}>
                      <span>
                        <strong>{item.title}</strong>
                        {!item.readAt && (
                          <i aria-label="Unread notification" />
                        )}
                      </span>
                      <span>{item.message}</span>
                      <time dateTime={item.createdAt}>
                        {notificationAge(item.createdAt)}
                      </time>
                    </span>
                    {markingId === item.id && (
                      <LoaderCircle
                        aria-hidden
                        className={styles.spinner}
                        size={16}
                      />
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}

          <a className={styles.settingsLink} href="/dashboard/settings#notification-preferences">
            Notification preferences
          </a>
        </section>
      )}
    </div>
  );
}
