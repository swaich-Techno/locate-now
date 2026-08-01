"use client";

import {
  BellRing,
  CircleAlert,
  LoaderCircle,
  RefreshCw,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import styles from "./notification-preferences.module.css";

const eventDefinitions = [
  {
    event: "LINK_OPENED",
    label: "Link opened",
    description: "When the recipient opens a current tracking link.",
  },
  {
    event: "PERMISSION_GRANTED",
    label: "Permission active",
    description: "When an accepted location confirms permission is active.",
  },
  {
    event: "FIRST_LOCATION",
    label: "First location",
    description: "When the first validated location reaches Locate Now.",
  },
  {
    event: "LOCATION_STALE",
    label: "Location delayed",
    description: "When updates pause beyond the normal freshness window.",
  },
  {
    event: "RECIPIENT_STOPPED",
    label: "Recipient stopped",
    description: "When the recipient stops sharing on their device.",
  },
  {
    event: "RECIPIENT_OFFLINE",
    label: "Recipient offline",
    description: "When no update arrives for the offline threshold.",
  },
  {
    event: "EXPIRING_SOON",
    label: "Expiring soon",
    description: "When an open tracking request has less than one hour left.",
  },
  {
    event: "EXPIRED",
    label: "Request expired",
    description: "When a tracking request reaches its scheduled expiry.",
  },
  {
    event: "LINK_REGENERATED",
    label: "Link replaced",
    description: "When a sender creates a replacement tracking link.",
  },
  {
    event: "SUSPICIOUS_JUMP",
    label: "Unusual location change",
    description: "When conservative checks flag a possible GPS jump.",
  },
] as const;

type NotificationEvent = (typeof eventDefinitions)[number]["event"];
type PreferenceMap = Record<NotificationEvent, boolean>;

type ApiEnvelope<T> =
  | { ok: true; data: T }
  | { ok: false; error: { message: string } };

const defaultPreferences = Object.fromEntries(
  eventDefinitions.map(({ event }) => [event, true]),
) as PreferenceMap;

export function NotificationPreferences() {
  const [preferences, setPreferences] =
    useState<PreferenceMap>(defaultPreferences);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState<NotificationEvent | null>(null);
  const [error, setError] = useState("");
  const [savedMessage, setSavedMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/notification-preferences", {
        cache: "no-store",
      });
      const result = (await response.json()) as ApiEnvelope<{
        channel: "IN_APP";
        events: PreferenceMap;
      }>;
      if (!response.ok || !result.ok) {
        throw new Error(
          result.ok
            ? "Notification preferences are temporarily unavailable."
            : result.error.message,
        );
      }
      setPreferences(result.data.events);
      setReady(true);
      setError("");
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Notification preferences are temporarily unavailable.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initialLoad = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(initialLoad);
  }, [load]);

  async function updatePreference(
    event: NotificationEvent,
    enabled: boolean,
  ) {
    if (saving) return;
    const previous = preferences[event];
    setPreferences((current) => ({ ...current, [event]: enabled }));
    setSaving(event);
    setError("");
    setSavedMessage("");
    try {
      const response = await fetch("/api/notification-preferences", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ events: { [event]: enabled } }),
      });
      const result = (await response.json()) as ApiEnvelope<{
        channel: "IN_APP";
        events: PreferenceMap;
      }>;
      if (!response.ok || !result.ok) {
        throw new Error(
          result.ok
            ? "This preference could not be saved."
            : result.error.message,
        );
      }
      setPreferences(result.data.events);
      setSavedMessage("Preference saved.");
    } catch (saveError) {
      setPreferences((current) => ({ ...current, [event]: previous }));
      setError(
        saveError instanceof Error
          ? saveError.message
          : "This preference could not be saved.",
      );
    } finally {
      setSaving(null);
    }
  }

  return (
    <article
      className={`wp-settings-card ${styles.card}`}
      id="notification-preferences"
    >
      <div className="wp-settings-heading">
        <span>
          <BellRing aria-hidden="true" size={20} />
        </span>
        <div>
          <p className="eyebrow">IN-APP ALERTS</p>
          <h2>Tracking notifications</h2>
        </div>
      </div>
      <p className={styles.intro}>
        Choose which operational events appear in your Locate Now notification
        center. These preferences apply only to your account.
      </p>
      <div className={styles.channel}>
        <span aria-hidden />
        <div>
          <strong>In-app notifications</strong>
          <small>Active for this workspace</small>
        </div>
      </div>

      {loading ? (
        <div className={styles.state} role="status">
          <LoaderCircle
            aria-hidden
            className={styles.spinner}
            size={20}
          />
          Loading preferences…
        </div>
      ) : error && !ready ? (
        <div className={styles.state} role="alert">
          <CircleAlert aria-hidden size={19} />
          <span>{error}</span>
          <button onClick={() => void load()} type="button">
            <RefreshCw aria-hidden size={15} />
            Try again
          </button>
        </div>
      ) : (
        <fieldset className={styles.preferences}>
          <legend>Tracking events</legend>
          {eventDefinitions.map(({ event, label, description }) => (
            <label className={styles.preference} key={event}>
              <span>
                <strong>{label}</strong>
                <small>{description}</small>
              </span>
              <span className={styles.switch}>
                <input
                  checked={preferences[event]}
                  disabled={saving !== null}
                  onChange={(change) =>
                    void updatePreference(event, change.target.checked)
                  }
                  type="checkbox"
                />
                <span aria-hidden />
              </span>
              {saving === event && (
                <LoaderCircle
                  aria-label={`Saving ${label}`}
                  className={styles.rowSpinner}
                  size={14}
                />
              )}
            </label>
          ))}
        </fieldset>
      )}

      {(error || savedMessage) && (
        <p
          className={error ? styles.inlineError : styles.saved}
          role={error ? "alert" : "status"}
        >
          {error || savedMessage}
        </p>
      )}
      <p className="wp-card-note">
        New preferences default to on. Email, SMS, WhatsApp, and webhook
        channels are not enabled from this screen.
      </p>
    </article>
  );
}
