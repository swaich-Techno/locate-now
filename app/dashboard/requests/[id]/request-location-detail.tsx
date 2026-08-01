"use client";

import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Clock3,
  Copy,
  Gauge,
  History,
  LoaderCircle,
  MapPin,
  Navigation,
  Radio,
  RefreshCw,
  Route,
  Satellite,
  ShieldCheck,
  TimerReset,
  WifiOff,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import styles from "./request-location-detail.module.css";

type LocationHistoryItem = {
  id: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  altitude: number | null;
  heading: number | null;
  speed: number | null;
  capturedAt: string;
  receivedAt: string;
  source: "BROWSER_GEOLOCATION";
  queuedOffline: boolean;
};

type RequestContext = {
  id: string;
  publicId: string;
  title: string;
  driverName: string;
  driverPhone: string;
  vehicleLabel: string;
  jobNumber: string;
  reasonForLocation: string;
  requesterName: string;
  requesterDepartment: string;
  supportPhone: string;
  status: string;
  startsAt: string;
  expiresAt: string;
  consentedAt: string | null;
  firstLocationAt: string | null;
  lastLocationAt: string | null;
  endedAt: string | null;
  locationCount: number;
  pingCount: number;
  createdAt: string;
  latestLocation: Omit<LocationHistoryItem, "id"> | null;
};

type LocationHistoryPage = {
  request: RequestContext;
  locations: LocationHistoryItem[];
  page: {
    hasMore: boolean;
    nextCursor: string | null;
    limit: number;
  };
};

type ApiEnvelope<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      error: { message: string; code?: string };
    };

const statusLabels: Record<string, string> = {
  CREATED: "Created",
  MESSAGE_SENT: "Link sent",
  LINK_OPENED: "Link opened",
  CONSENT_GRANTED: "Consent granted",
  ACTIVE: "Live",
  LOCATION_STALE: "Location stale",
  RECIPIENT_OFFLINE: "Recipient offline",
  RECIPIENT_STOPPED: "Sharing stopped",
  LINK_REPLACED: "Link replaced",
  ENDED_BY_SENDER: "Ended",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired",
  ARCHIVED: "Archived",
};

function absoluteDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function age(value: string, now: number) {
  const elapsedSeconds = Math.max(
    0,
    Math.floor((now - new Date(value).getTime()) / 1_000),
  );
  if (elapsedSeconds < 10) return "just now";
  if (elapsedSeconds < 60) return `${elapsedSeconds}s ago`;
  const minutes = Math.floor(elapsedSeconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function coordinates(location: {
  latitude: number;
  longitude: number;
}) {
  return `${location.latitude.toFixed(6)}, ${location.longitude.toFixed(6)}`;
}

function mapUrl(location: { latitude: number; longitude: number }) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${location.latitude},${location.longitude}`,
  )}`;
}

function speedLabel(speed: number | null) {
  return speed == null ? "Not reported" : `${Math.round(speed * 3.6)} km/h`;
}

function accuracyLabel(accuracy: number) {
  return `±${Math.round(accuracy)} m`;
}

export function RequestLocationDetail({
  canUpgrade,
  requestId,
}: {
  canUpgrade: boolean;
  requestId: string;
}) {
  const [requestContext, setRequestContext] =
    useState<RequestContext | null>(null);
  const [locations, setLocations] = useState<LocationHistoryItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const [copiedId, setCopiedId] = useState("");
  const [now, setNow] = useState(() => Date.now());

  const loadLocations = useCallback(
    async (cursor?: string) => {
      const isNextPage = Boolean(cursor);
      if (isNextPage) setLoadingMore(true);
      else setLoading(true);
      setError("");
      setErrorCode("");

      try {
        const query = new URLSearchParams({ limit: "25" });
        if (cursor) query.set("cursor", cursor);
        const response = await fetch(
          `/api/requests/${encodeURIComponent(requestId)}/locations?${query}`,
          { cache: "no-store" },
        );
        const payload =
          (await response.json()) as ApiEnvelope<LocationHistoryPage>;
        if (!payload.ok) {
          setErrorCode(payload.error.code ?? "");
          throw new Error(payload.error.message);
        }

        setRequestContext(payload.data.request);
        setLocations((current) => {
          if (!isNextPage) return payload.data.locations;
          const known = new Set(current.map((item) => item.id));
          return [
            ...current,
            ...payload.data.locations.filter((item) => !known.has(item.id)),
          ];
        });
        setNextCursor(payload.data.page.nextCursor);
        setHasMore(payload.data.page.hasMore);
        setErrorCode("");
      } catch (loadError) {
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Location history could not be loaded.",
        );
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [requestId],
  );

  useEffect(() => {
    // This effect starts the first tenant-authorized history request.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadLocations();
  }, [loadLocations]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const latest = requestContext?.latestLocation ?? null;
  const statusLabel = requestContext
    ? (statusLabels[requestContext.status] ?? requestContext.status)
    : "";
  const detailPairs = useMemo(() => {
    if (!requestContext) return [];
    return [
      ["Driver", requestContext.driverName],
      ["Vehicle", requestContext.vehicleLabel || "Not provided"],
      ["Job / work order", requestContext.jobNumber || "Not provided"],
      ["Reason", requestContext.reasonForLocation],
      [
        "Requested by",
        [requestContext.requesterName, requestContext.requesterDepartment]
          .filter(Boolean)
          .join(" · ") || "Not provided",
      ],
      ["Started", absoluteDate(requestContext.startsAt)],
      ["Expires", absoluteDate(requestContext.expiresAt)],
      ["Captured readings", String(requestContext.locationCount)],
    ];
  }, [requestContext]);

  async function copyLocation(
    id: string,
    location: { latitude: number; longitude: number },
  ) {
    try {
      await navigator.clipboard.writeText(coordinates(location));
      setCopiedId(id);
      window.setTimeout(
        () => setCopiedId((current) => (current === id ? "" : current)),
        1_800,
      );
    } catch {
      setError("Coordinates could not be copied. Select and copy them manually.");
    }
  }

  if (loading && !requestContext) {
    return (
      <section
        aria-busy="true"
        aria-label="Loading request location history"
        className={styles.loadingState}
        role="status"
      >
        <LoaderCircle aria-hidden="true" className={styles.spinner} size={24} />
        <div>
          <strong>Loading location history</strong>
          <span>Retrieving retained readings for this request.</span>
        </div>
      </section>
    );
  }

  if (!requestContext) {
    const needsUpgrade = [
      "FEATURE_NOT_INCLUDED",
      "SUBSCRIPTION_NOT_ACTIVATED",
      "SUBSCRIPTION_INACTIVE",
      "PAID_PLAN_REQUIRED",
    ].includes(errorCode);
    return (
      <section className={styles.errorState} role="alert">
        {needsUpgrade ? (
          <ShieldCheck aria-hidden="true" size={24} />
        ) : (
          <AlertCircle aria-hidden="true" size={24} />
        )}
        <div>
          <h1>
            {needsUpgrade
              ? "Route history requires Business or higher"
              : "Location history is unavailable"}
          </h1>
          <p>{error || "This request could not be loaded."}</p>
          <div className={styles.errorActions}>
            {!needsUpgrade && (
              <button onClick={() => void loadLocations()} type="button">
                <RefreshCw aria-hidden="true" size={17} />
                Try again
              </button>
            )}
            {needsUpgrade && canUpgrade && (
              <Link href="/dashboard/billing">
                Review Business plans
              </Link>
            )}
            <Link href="/dashboard">Return to live dispatch</Link>
          </div>
          {needsUpgrade && !canUpgrade && (
            <small>
              Ask a company administrator to review the workspace plan.
            </small>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className={styles.page}>
      <header className={styles.heading}>
        <div>
          <Link className={styles.backLink} href="/dashboard">
            <ArrowLeft aria-hidden="true" size={17} />
            Live dispatch
          </Link>
          <p className="eyebrow">REQUEST LOCATION HISTORY</p>
          <h1>{requestContext.title}</h1>
          <p>
            Review the current coordinate and retained readings for{" "}
            {requestContext.driverName}. History is shown newest first.
          </p>
        </div>
        <span
          className={`${styles.status} ${styles[`status_${requestContext.status}`] ?? ""}`}
        >
          <Radio aria-hidden="true" size={16} />
          {statusLabel}
        </span>
      </header>

      {error && (
        <div className={styles.inlineError} role="alert">
          <AlertCircle aria-hidden="true" size={18} />
          <span>{error}</span>
        </div>
      )}

      <div className={styles.contextGrid}>
        <article className={styles.latestCard}>
          <div className={styles.cardHeading}>
            <span className={styles.iconTile}>
              <MapPin aria-hidden="true" size={20} />
            </span>
            <div>
              <p className="eyebrow">CURRENT SNAPSHOT</p>
              <h2>Latest coordinate</h2>
            </div>
          </div>

          {latest ? (
            <>
              <strong className={styles.coordinateText}>
                {coordinates(latest)}
              </strong>
              <div className={styles.badgeRow}>
                <span className={styles.freshnessBadge}>
                  <Clock3 aria-hidden="true" size={14} />
                  Captured {age(latest.capturedAt, now)}
                </span>
                {latest.queuedOffline && (
                  <span className={styles.offlineBadge}>
                    <WifiOff aria-hidden="true" size={14} />
                    Queued offline
                  </span>
                )}
              </div>
              <dl className={styles.snapshotMetrics}>
                <div>
                  <dt>Received</dt>
                  <dd>{age(latest.receivedAt, now)}</dd>
                </div>
                <div>
                  <dt>Accuracy</dt>
                  <dd>{accuracyLabel(latest.accuracy)}</dd>
                </div>
                <div>
                  <dt>Speed</dt>
                  <dd>{speedLabel(latest.speed)}</dd>
                </div>
              </dl>
              <div className={styles.locationActions}>
                <button
                  onClick={() => void copyLocation("latest", latest)}
                  type="button"
                >
                  {copiedId === "latest" ? (
                    <Check aria-hidden="true" size={17} />
                  ) : (
                    <Copy aria-hidden="true" size={17} />
                  )}
                  {copiedId === "latest" ? "Copied" : "Copy coordinates"}
                </button>
                <a
                  href={mapUrl(latest)}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  <Navigation aria-hidden="true" size={17} />
                  Open map
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              </div>
            </>
          ) : (
            <div className={styles.noSnapshot}>
              <Satellite aria-hidden="true" size={23} />
              <div>
                <strong>Waiting for the first coordinate</strong>
                <span>
                  This request has no retained location reading yet.
                </span>
              </div>
            </div>
          )}
        </article>

        <article className={styles.contextCard}>
          <div className={styles.cardHeading}>
            <span className={styles.iconTile}>
              <Route aria-hidden="true" size={20} />
            </span>
            <div>
              <p className="eyebrow">REQUEST CONTEXT</p>
              <h2>Dispatch details</h2>
            </div>
          </div>
          <dl className={styles.contextList}>
            {detailPairs.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <div className={styles.trustNote}>
            <ShieldCheck aria-hidden="true" size={18} />
            <span>
              Visible only to the request sender and company administrators.
            </span>
          </div>
        </article>
      </div>

      <section aria-labelledby="location-history-heading" className={styles.historyCard}>
        <div className={styles.historyHeading}>
          <div className={styles.cardHeading}>
            <span className={styles.iconTile}>
              <History aria-hidden="true" size={20} />
            </span>
            <div>
              <p className="eyebrow">RETAINED READINGS</p>
              <h2 id="location-history-heading">Location history</h2>
            </div>
          </div>
          <span>{locations.length} loaded</span>
        </div>

        {locations.length === 0 ? (
          <div className={styles.emptyHistory}>
            <TimerReset aria-hidden="true" size={26} />
            <h3>No location readings yet</h3>
            <p>
              Captured coordinates will appear here after the recipient grants
              consent and starts sharing.
            </p>
          </div>
        ) : (
          <ol className={styles.historyList}>
            {locations.map((location, index) => (
              <li className={styles.historyItem} key={location.id}>
                <span className={styles.sequence} aria-hidden="true">
                  {index + 1}
                </span>
                <div className={styles.historyMain}>
                  <div className={styles.historyTitle}>
                    <strong>{coordinates(location)}</strong>
                    {location.queuedOffline && (
                      <span className={styles.offlineBadge}>
                        <WifiOff aria-hidden="true" size={13} />
                        Queued offline
                      </span>
                    )}
                  </div>
                  <span title={absoluteDate(location.capturedAt)}>
                    Captured {age(location.capturedAt, now)}
                  </span>
                  <small>
                    Received {age(location.receivedAt, now)} ·{" "}
                    {absoluteDate(location.receivedAt)}
                  </small>
                </div>
                <dl className={styles.readingMetrics}>
                  <div>
                    <dt>
                      <Satellite aria-hidden="true" size={14} />
                      Accuracy
                    </dt>
                    <dd>{accuracyLabel(location.accuracy)}</dd>
                  </div>
                  <div>
                    <dt>
                      <Gauge aria-hidden="true" size={14} />
                      Speed
                    </dt>
                    <dd>{speedLabel(location.speed)}</dd>
                  </div>
                </dl>
                <div className={styles.rowActions}>
                  <button
                    aria-label={`Copy coordinates captured ${absoluteDate(location.capturedAt)}`}
                    onClick={() => void copyLocation(location.id, location)}
                    type="button"
                  >
                    {copiedId === location.id ? (
                      <Check aria-hidden="true" size={17} />
                    ) : (
                      <Copy aria-hidden="true" size={17} />
                    )}
                    <span>{copiedId === location.id ? "Copied" : "Copy"}</span>
                  </button>
                  <a
                    aria-label={`Open coordinates captured ${absoluteDate(location.capturedAt)} in Google Maps`}
                    href={mapUrl(location)}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    <Navigation aria-hidden="true" size={17} />
                    <span>Map</span>
                  </a>
                </div>
              </li>
            ))}
          </ol>
        )}

        {hasMore && nextCursor && (
          <div className={styles.loadMore}>
            <button
              disabled={loadingMore}
              onClick={() => void loadLocations(nextCursor)}
              type="button"
            >
              {loadingMore ? (
                <LoaderCircle
                  aria-hidden="true"
                  className={styles.spinner}
                  size={18}
                />
              ) : (
                <History aria-hidden="true" size={18} />
              )}
              {loadingMore ? "Loading readings…" : "Load older readings"}
            </button>
          </div>
        )}
      </section>
    </section>
  );
}
