"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertCircle,
  Archive,
  Bell,
  Building2,
  Check,
  ChevronRight,
  CircleHelp,
  Clipboard,
  Clock3,
  Copy,
  Crosshair,
  CreditCard,
  ExternalLink,
  Gauge,
  LayoutDashboard,
  Link2,
  LoaderCircle,
  LocateFixed,
  LogOut,
  MapPin,
  Menu,
  Navigation,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Settings,
  Share2,
  ShieldCheck,
  Satellite,
  Square,
  Users,
  X,
} from "lucide-react";
import { TrackingShareCard } from "@/components/tracking-share-card";
import type { SessionUser } from "@/lib/auth";
import {
  formatCoordinatePair,
  googleMapsPointUrl,
  googleMapsSatelliteUrl,
  parseCoordinateInput,
  validateCoordinatePair,
} from "@/lib/location-coordinates";

type LatestLocation = {
  latitude: number;
  longitude: number;
  accuracy: number;
  speed: number | null;
  heading: number | null;
  capturedAt: string;
  receivedAt: string;
  queuedOffline: boolean;
};

type TrackingItem = {
  id: string;
  publicId: string;
  title: string;
  driverName: string;
  driverPhone: string;
  vehicleLabel: string;
  canManage: boolean;
  status:
    | "DRAFT"
    | "CREATED"
    | "MESSAGE_SENT"
    | "LINK_OPENED"
    | "WAITING_FOR_PERMISSION"
    | "ACTIVE"
    | "LOCATION_STALE"
    | "RECIPIENT_STOPPED"
    | "RECIPIENT_OFFLINE"
    | "ENDED_BY_SENDER"
    | "COMPLETED"
    | "CANCELLED"
    | "EXPIRED"
    | "LINK_REPLACED"
    | "ARCHIVED";
  startsAt: string;
  expiresAt: string;
  consentedAt: string | null;
  firstLocationAt: string | null;
  lastLocationAt: string | null;
  endedAt: string | null;
  pingCount: number;
  latestLocation: LatestLocation | null;
  createdAt: string;
};

type BillingPeek = {
  plan?: { name: string };
  subscription?: { status: string; currentPeriodEnd: string };
  usage?: {
    includedRequests: number;
    requestsUsed: number;
    remaining: number;
    percentage: number;
    warningThreshold: number;
  };
};

type ApiEnvelope<T> =
  | { ok: true; data: T }
  | { ok: false; error: { message: string; code?: string } };

const emptyForm = {
  driverName: "",
  driverPhone: "",
  vehicleLabel: "",
  title: "",
  expiresInHours: "24",
};

const OPEN_REQUEST_STATUSES = new Set<TrackingItem["status"]>([
  "DRAFT",
  "CREATED",
  "MESSAGE_SENT",
  "LINK_OPENED",
  "WAITING_FOR_PERMISSION",
  "ACTIVE",
  "LOCATION_STALE",
  "RECIPIENT_STOPPED",
  "RECIPIENT_OFFLINE",
]);

const ARCHIVABLE_REQUEST_STATUSES = new Set<TrackingItem["status"]>([
  "ENDED_BY_SENDER",
  "COMPLETED",
  "CANCELLED",
  "EXPIRED",
]);

function ago(value: string | null | undefined, now: number) {
  if (!value) return "Waiting";
  const delta = Math.max(0, now - new Date(value).getTime());
  if (delta < 60_000) return "Just now";
  if (delta < 3_600_000) return `${Math.floor(delta / 60_000)}m ago`;
  if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)}h ago`;
  return `${Math.floor(delta / 86_400_000)}d ago`;
}

function accuracy(value?: number) {
  if (value === undefined) return "—";
  return value < 1000 ? `±${Math.round(value)} m` : `±${(value / 1000).toFixed(1)} km`;
}

function statusLabel(item: TrackingItem, now: number) {
  if (item.status === "ACTIVE") {
    if (!item.latestLocation) return "sharing active";
    const age = now - new Date(item.latestLocation.capturedAt).getTime();
    return age <= 45_000 ? "live now" : "last seen";
  }
  const labels: Partial<Record<TrackingItem["status"], string>> = {
    DRAFT: "draft",
    CREATED: "ready to send",
    MESSAGE_SENT: "message sent",
    LINK_OPENED: "link opened",
    WAITING_FOR_PERMISSION: "permission pending",
    LOCATION_STALE: "location stale",
    RECIPIENT_STOPPED: "sharing stopped",
    RECIPIENT_OFFLINE: "recipient offline",
    ENDED_BY_SENDER: "ended by sender",
    LINK_REPLACED: "link replaced",
  };
  return labels[item.status] ?? item.status.toLowerCase();
}

export function DashboardClient({ user }: { user: SessionUser }) {
  const [items, setItems] = useState<TrackingItem[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [showMobileNav, setShowMobileNav] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState("");
  const [createdLink, setCreatedLink] = useState("");
  const [createdRequestId, setCreatedRequestId] = useState("");
  const [copied, setCopied] = useState(false);
  const [requestAction, setRequestAction] = useState("");
  const [locationAction, setLocationAction] = useState<
    "copy" | "details" | "share" | ""
  >("");
  const [locationShareStatus, setLocationShareStatus] = useState({
    requestId: "",
    message: "",
  });
  const [billing, setBilling] = useState<BillingPeek | null>(null);
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);
  const [now, setNow] = useState(0);
  const [manualLatitude, setManualLatitude] = useState("");
  const [manualLongitude, setManualLongitude] = useState("");
  const [manualPaste, setManualPaste] = useState("");
  const [manualCoordinateError, setManualCoordinateError] = useState("");
  const [manualCoordinate, setManualCoordinate] = useState<{
    requestId: string;
    latitude: number;
    longitude: number;
  } | null>(null);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setRefreshing(true);
    try {
      const response = await fetch("/api/requests", { cache: "no-store" });
      const payload = (await response.json()) as ApiEnvelope<{ requests: TrackingItem[] }>;
      if (!payload.ok) throw new Error(payload.error.message);
      setItems(payload.data.requests);
      setSelectedId((current) =>
        payload.data.requests.some((item) => item.id === current)
          ? current
          : payload.data.requests[0]?.id ?? "",
      );
      setError("");
      setLastRefresh(new Date());
      setNow(Date.now());
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load tracking requests.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const initialTimer = window.setTimeout(() => {
      void load(true);
      void fetch("/api/billing/summary", { cache: "no-store" })
        .then(async (response) => {
          const payload = (await response.json()) as ApiEnvelope<BillingPeek>;
          if (payload.ok) setBilling(payload.data);
        })
        .catch(() => undefined);
    }, 0);
    const timer = window.setInterval(() => void load(true), 5_000);
    const clock = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(timer);
      window.clearInterval(clock);
    };
  }, [load]);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return items;
    return items.filter((item) =>
      [item.driverName, item.vehicleLabel, item.title, item.status]
        .join(" ")
        .toLowerCase()
        .includes(normalized),
    );
  }, [items, query]);
  const selected = items.find((item) => item.id === selectedId) ?? filtered[0] ?? items[0];
  const liveCount = items.filter((item) => {
    if (!item.latestLocation || item.status !== "ACTIVE") return false;
    return now - new Date(item.latestLocation.capturedAt).getTime() <= 45_000;
  }).length;
  const pendingCount = items.filter(
    (item) => OPEN_REQUEST_STATUSES.has(item.status) && !item.latestLocation,
  ).length;

  async function createRequest(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreating(true);
    setFormError("");
    try {
      const response = await fetch("/api/requests", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...form,
          title: form.title || undefined,
          driverPhone: form.driverPhone || undefined,
          vehicleLabel: form.vehicleLabel || undefined,
          expiresInHours: Number(form.expiresInHours),
        }),
      });
      const payload = (await response.json()) as ApiEnvelope<{
        request: { id: string };
        trackingUrl: string;
      }>;
      if (!payload.ok) throw new Error(payload.error.message);
      setCreatedLink(payload.data.trackingUrl);
      setCreatedRequestId(payload.data.request.id);
      setShowCreate(false);
      setForm(emptyForm);
      void load(true);
    } catch (createError) {
      setFormError(
        createError instanceof Error ? createError.message : "Could not create the tracking link.",
      );
    } finally {
      setCreating(false);
    }
  }

  async function copyLink() {
    await navigator.clipboard.writeText(createdLink);
    setCopied(true);
    if (createdRequestId) void markLinkSent(createdRequestId);
    window.setTimeout(() => setCopied(false), 2_000);
  }

  async function markLinkSent(requestId: string) {
    try {
      const response = await fetch(`/api/requests/${requestId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "MARK_SENT" }),
      });
      const payload = (await response.json()) as ApiEnvelope<{
        status: string;
      }>;
      if (!payload.ok) throw new Error(payload.error.message);
      void load(true);
    } catch (markError) {
      setError(
        markError instanceof Error
          ? markError.message
          : "The link was shared, but its delivery state could not be recorded.",
      );
    }
  }

  async function copyCoordinates(item: TrackingItem) {
    if (!item.latestLocation || locationAction) return;
    setLocationAction("copy");
    setLocationShareStatus({ requestId: item.id, message: "" });
    try {
      await navigator.clipboard.writeText(
        formatCoordinatePair(
          item.latestLocation.latitude,
          item.latestLocation.longitude,
        ),
      );
      setLocationShareStatus({
        requestId: item.id,
        message: "Latest coordinates copied.",
      });
    } catch {
      setLocationShareStatus({
        requestId: item.id,
        message:
          "Clipboard access is unavailable. The coordinates remain visible for manual copying.",
      });
    } finally {
      setLocationAction("");
    }
  }

  async function copyLocationDetails(item: TrackingItem) {
    if (!item.latestLocation || locationAction) return;
    setLocationAction("details");
    setLocationShareStatus({ requestId: item.id, message: "" });
    const location = item.latestLocation;
    const details = [
      `Latitude: ${location.latitude.toFixed(6)}`,
      `Longitude: ${location.longitude.toFixed(6)}`,
      `Accuracy: ${accuracy(location.accuracy)}`,
      `Captured: ${new Date(location.capturedAt).toISOString()}`,
      `Received: ${new Date(location.receivedAt).toISOString()}`,
      `Speed: ${location.speed == null ? "Unavailable" : `${(location.speed * 3.6).toFixed(1)} km/h`}`,
      `Heading: ${location.heading == null ? "Unavailable" : `${location.heading.toFixed(0)}°`}`,
    ].join("\n");
    try {
      await navigator.clipboard.writeText(details);
      setLocationShareStatus({
        requestId: item.id,
        message: "Full location details copied.",
      });
    } catch {
      setLocationShareStatus({
        requestId: item.id,
        message: "Clipboard access is unavailable on this device.",
      });
    } finally {
      setLocationAction("");
    }
  }

  async function copySingleCoordinate(
    item: TrackingItem,
    axis: "latitude" | "longitude",
  ) {
    if (!item.latestLocation || locationAction) return;
    setLocationAction("copy");
    setLocationShareStatus({ requestId: item.id, message: "" });
    try {
      await navigator.clipboard.writeText(
        item.latestLocation[axis].toFixed(6),
      );
      setLocationShareStatus({
        requestId: item.id,
        message: `${axis === "latitude" ? "Latitude" : "Longitude"} copied.`,
      });
    } catch {
      setLocationShareStatus({
        requestId: item.id,
        message: "Clipboard access is unavailable on this device.",
      });
    } finally {
      setLocationAction("");
    }
  }

  function goToCoordinates(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    setManualCoordinateError("");
    try {
      const parsed = manualPaste.trim()
        ? parseCoordinateInput(manualPaste)
        : manualLatitude.trim() && manualLongitude.trim()
          ? validateCoordinatePair(
              Number(manualLatitude),
              Number(manualLongitude),
            )
          : (() => {
              throw new RangeError(
                "Enter latitude and longitude, or paste coordinates or a supported Google Maps URL.",
              );
            })();
      setManualLatitude(parsed.latitude.toString());
      setManualLongitude(parsed.longitude.toString());
      setManualCoordinate({
        requestId: selected.id,
        latitude: parsed.latitude,
        longitude: parsed.longitude,
      });
    } catch (coordinateError) {
      setManualCoordinateError(
        coordinateError instanceof Error
          ? coordinateError.message
          : "The coordinates could not be parsed.",
      );
    }
  }

  async function shareLatestPoint(item: TrackingItem) {
    if (!item.latestLocation || locationAction) return;
    const coordinates = formatCoordinatePair(
      item.latestLocation.latitude,
      item.latestLocation.longitude,
    );
    const url = googleMapsPointUrl(
      item.latestLocation.latitude,
      item.latestLocation.longitude,
    );

    setLocationAction("share");
    setLocationShareStatus({ requestId: item.id, message: "" });
    try {
      if (typeof navigator.share === "function") {
        try {
          await navigator.share({
            title: `${item.driverName} latest location`,
            text: `Latest recorded point for ${item.driverName}: ${coordinates}.`,
            url,
          });
          setLocationShareStatus({
            requestId: item.id,
            message: "Latest point shared.",
          });
          return;
        } catch (shareError) {
          if (
            shareError instanceof DOMException &&
            shareError.name === "AbortError"
          ) {
            return;
          }
        }
      }

      await navigator.clipboard.writeText(url);
      setLocationShareStatus({
        requestId: item.id,
        message: "Device sharing is unavailable, so the map link was copied.",
      });
    } catch {
      setLocationShareStatus({
        requestId: item.id,
        message:
          "This device could not share or copy the map link. Use Open map instead.",
      });
    } finally {
      setLocationAction("");
    }
  }

  async function manageRequest(
    item: TrackingItem,
    action: "END" | "ARCHIVE",
  ) {
    const confirmed = window.confirm(
      action === "END"
        ? `End the location request for ${item.driverName}? The current link will stop accepting location updates immediately.`
        : `Archive the completed request for ${item.driverName}?`,
    );
    if (!confirmed) return;

    setRequestAction(`${action}:${item.id}`);
    try {
      const response = await fetch(`/api/requests/${item.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const payload = (await response.json()) as ApiEnvelope<{
        status: string;
      }>;
      if (!payload.ok) throw new Error(payload.error.message);
      setError("");
      void load(true);
    } catch (actionError) {
      setError(
        actionError instanceof Error
          ? actionError.message
          : "The request could not be updated.",
      );
    } finally {
      setRequestAction("");
    }
  }

  async function regenerateLink(item: TrackingItem) {
    const confirmed = window.confirm(
      `Replace the secure link for ${item.driverName}? The current link will stop working immediately, including on a device that is already sharing.`,
    );
    if (!confirmed) return;

    setRequestAction(`REGENERATE:${item.id}`);
    try {
      const response = await fetch(`/api/requests/${item.id}/regenerate`, {
        method: "POST",
      });
      const payload = (await response.json()) as ApiEnvelope<{
        request: { id: string };
        trackingUrl: string;
      }>;
      if (!payload.ok) throw new Error(payload.error.message);
      setCreatedLink(payload.data.trackingUrl);
      setCreatedRequestId(payload.data.request.id);
      setCopied(false);
      setError("");
      void load(true);
    } catch (regenerateError) {
      setError(
        regenerateError instanceof Error
          ? regenerateError.message
          : "The secure link could not be replaced.",
      );
    } finally {
      setRequestAction("");
    }
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/";
  }

  const selectedManualCoordinate =
    selected && manualCoordinate?.requestId === selected.id
      ? manualCoordinate
      : null;
  const mapPoint = selectedManualCoordinate ?? selected?.latestLocation;
  const mapUrl = mapPoint
    ? `https://maps.google.com/maps?q=${encodeURIComponent(
        formatCoordinatePair(mapPoint.latitude, mapPoint.longitude),
      )}&z=16&output=embed`
    : "";

  return (
    <div className="app-shell">
      <aside className={`app-sidebar ${showMobileNav ? "is-open" : ""}`}>
        <div className="app-brand">
          <span className="app-brand-mark" aria-hidden="true"><LocateFixed size={22} /></span>
          <span><strong>Locate Now</strong><small>Dispatch workspace</small></span>
        </div>
        <nav className="app-nav" aria-label="Main navigation">
          <Link className="is-active" href="/dashboard"><LayoutDashboard size={18} /> Live dispatch</Link>
          <Link href="/dashboard/team"><Users size={18} /> Team</Link>
          <Link href="/dashboard/branches"><Building2 size={18} /> Branches</Link>
          <Link href="/dashboard/billing"><CreditCard size={18} /> Billing</Link>
          <Link href="/dashboard/settings"><Settings size={18} /> Settings</Link>
        </nav>
        <div className="sidebar-plan">
          <div><Gauge size={18} /><span>{billing?.plan?.name ?? "Free Trial"}</span></div>
          <strong>
            {billing?.usage
              ? `${billing.usage.requestsUsed} of ${billing.usage.includedRequests}`
              : "Loading usage"}
          </strong>
          <div className="mini-progress" aria-hidden="true">
            <span style={{ width: `${Math.min(100, billing?.usage?.percentage ?? 0)}%` }} />
          </div>
          <Link href="/dashboard/billing">Manage plan <ChevronRight size={15} /></Link>
        </div>
        <button className="sidebar-user" type="button" onClick={logout}>
          <span>{user.fullName.slice(0, 1).toUpperCase()}</span>
          <span><strong>{user.fullName}</strong><small>{user.email}</small></span>
          <LogOut size={17} aria-label="Sign out" />
        </button>
      </aside>

      {showMobileNav && (
        <button className="nav-scrim" aria-label="Close navigation" onClick={() => setShowMobileNav(false)} />
      )}

      <main className="app-main">
        <header className="app-topbar">
          <div className="mobile-brand">
            <button className="icon-button" onClick={() => setShowMobileNav(true)} aria-label="Open navigation">
              <Menu size={21} />
            </button>
            <strong>Locate Now</strong>
          </div>
          <div className="topbar-context">
            <span className="live-indicator"><i /> Operations online</span>
            <span>{lastRefresh ? `Updated ${ago(lastRefresh.toISOString(), now)}` : "Connecting…"}</span>
          </div>
          <div className="topbar-actions">
            <button className="icon-button" aria-label="Help"><CircleHelp size={19} /></button>
            <button className="icon-button notification-button" aria-label="Notifications"><Bell size={19} /><i /></button>
            <button className="primary-action compact" onClick={() => setShowCreate(true)}>
              <Plus size={18} /> Create &amp; share link
            </button>
          </div>
        </header>

        <section className="workspace">
          <div className="workspace-heading">
            <div>
              <p className="eyebrow">LIVE OPERATIONS</p>
              <h1>Know where the work is moving.</h1>
              <p>Create a consent-first tracking link, share it, and watch location updates arrive.</p>
            </div>
            <button className="primary-action desktop-create" onClick={() => setShowCreate(true)}>
              <Plus size={18} /> Create &amp; share link
            </button>
          </div>

          <div className="metric-row">
            <article className="metric-card">
              <span className="metric-icon live"><Radio size={19} /></span>
              <div><small>Live now</small><strong>{liveCount}</strong></div>
              <span className="metric-trend">Foreground sessions</span>
            </article>
            <article className="metric-card">
              <span className="metric-icon pending"><Clock3 size={19} /></span>
              <div><small>Awaiting response</small><strong>{pendingCount}</strong></div>
              <span className="metric-trend">Shared links</span>
            </article>
            <article className="metric-card">
              <span className="metric-icon total"><Navigation size={19} /></span>
              <div><small>Requests this cycle</small><strong>{billing?.usage?.requestsUsed ?? items.length}</strong></div>
              <span className="metric-trend">{billing?.usage?.remaining ?? "—"} remaining</span>
            </article>
            <article className="metric-card">
              <span className="metric-icon secure"><ShieldCheck size={19} /></span>
              <div><small>Data retention</small><strong>{billing?.plan?.name === "Business" ? "30d" : "7d"}</strong></div>
              <span className="metric-trend">Automatic cleanup</span>
            </article>
          </div>

          {error && (
            <div className="inline-alert" role="alert">
              <AlertCircle size={19} />
              <div><strong>Dispatch could not refresh</strong><span>{error}</span></div>
              <button onClick={() => void load()}>Try again</button>
            </div>
          )}

          <section className="dispatch-workbench" aria-label="Tracking requests">
            <div className="request-panel">
              <div className="panel-heading">
                <div><h2>Tracking requests</h2><span>{items.length} total</span></div>
                <button className="icon-button" onClick={() => void load()} aria-label="Refresh" disabled={refreshing}>
                  <RefreshCw size={18} className={refreshing ? "is-spinning" : ""} />
                </button>
              </div>
              <label className="search-field">
                <Search size={17} aria-hidden="true" />
                <span className="sr-only">Search requests</span>
                <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search driver or vehicle" />
              </label>

              <div className="request-list">
                {loading ? (
                  Array.from({ length: 4 }).map((_, index) => <div className="request-skeleton" key={index} />)
                ) : filtered.length ? (
                  filtered.map((item) => (
                    <button
                      type="button"
                      key={item.id}
                      className={`request-row ${selected?.id === item.id ? "is-selected" : ""}`}
                      onClick={() => {
                        setSelectedId(item.id);
                        setLocationShareStatus({ requestId: "", message: "" });
                      }}
                    >
                      <span className={`request-avatar status-${item.status.toLowerCase()}`}>
                        {item.driverName.slice(0, 1).toUpperCase()}
                      </span>
                      <span className="request-copy">
                        <span><strong>{item.driverName}</strong><i className={`status-dot ${statusLabel(item, now).replaceAll(" ", "-")}`} /></span>
                        <small>{item.vehicleLabel || item.title}</small>
                        <em>{statusLabel(item, now)} · {ago(item.lastLocationAt || item.createdAt, now)}</em>
                      </span>
                      <ChevronRight size={17} />
                    </button>
                  ))
                ) : (
                  <div className="empty-list">
                    <span><Link2 size={24} /></span>
                    <strong>{query ? "No matching requests" : "Create your first tracking link"}</strong>
                    <p>{query ? "Try another driver or vehicle name." : "Secure links take less than a minute to send."}</p>
                    {!query && <button onClick={() => setShowCreate(true)}>Create link</button>}
                  </div>
                )}
              </div>
            </div>

            <div className="map-panel">
              {selected ? (
                <>
                  <div className="map-toolbar">
                    <div>
                      <span className={`request-state-pill status-${selected.status.toLowerCase()}`}>
                        <i /> {statusLabel(selected, now)}
                      </span>
                      <h2>{selected.driverName}</h2>
                      <p>{selected.vehicleLabel || selected.title}</p>
                    </div>
                    <div className="map-actions">
                      {mapPoint && (
                        <a
                          className="secondary-action compact"
                          href={googleMapsPointUrl(
                            mapPoint.latitude,
                            mapPoint.longitude,
                          )}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Open map <ExternalLink size={16} />
                        </a>
                      )}
                      {selected.canManage &&
                        OPEN_REQUEST_STATUSES.has(selected.status) && (
                        <>
                          <button
                            className="secondary-action compact"
                            disabled={Boolean(requestAction)}
                            onClick={() => void regenerateLink(selected)}
                            type="button"
                          >
                            <RefreshCw
                              className={
                                requestAction ===
                                `REGENERATE:${selected.id}`
                                  ? "is-spinning"
                                  : undefined
                              }
                              size={15}
                            />
                            Replace link
                          </button>
                          <button
                            className="secondary-action compact danger"
                            disabled={Boolean(requestAction)}
                            onClick={() =>
                              void manageRequest(selected, "END")
                            }
                            type="button"
                          >
                            <Square size={15} /> End request
                          </button>
                        </>
                      )}
                      {selected.canManage &&
                        ARCHIVABLE_REQUEST_STATUSES.has(selected.status) && (
                        <button
                          className="secondary-action compact"
                          disabled={Boolean(requestAction)}
                          onClick={() =>
                            void manageRequest(selected, "ARCHIVE")
                          }
                          type="button"
                        >
                          <Archive size={15} /> Archive
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="map-canvas">
                    {mapUrl ? (
                      <iframe title={`${selected.driverName} latest location`} src={mapUrl} loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
                    ) : (
                      <div className="map-waiting">
                        <span className="map-pulse"><MapPin size={27} /></span>
                        <strong>Waiting for a location</strong>
                        <p>The map will appear as soon as {selected.driverName} starts sharing.</p>
                      </div>
                    )}
                    <div className="map-attribution-badge">
                      {selectedManualCoordinate ? (
                        <>
                          <Crosshair size={15} /> Manual search pin · driver
                          location unchanged
                        </>
                      ) : (
                        <>
                          <Activity size={15} /> {selected.pingCount} location
                          update{selected.pingCount === 1 ? "" : "s"}
                        </>
                      )}
                    </div>
                  </div>
                  <div className="coordinate-search-tool">
                    <div>
                      <span className="coordinate-icon" aria-hidden="true">
                        <Navigation size={18} />
                      </span>
                      <span>
                        <strong>Go to coordinates</strong>
                        <small>
                          Center a separate manual pin without changing the
                          tracked driver location.
                        </small>
                      </span>
                    </div>
                    <form onSubmit={goToCoordinates}>
                      <label>
                        <span>Latitude</span>
                        <input
                          inputMode="decimal"
                          onChange={(event) => {
                            setManualLatitude(event.target.value);
                            setManualPaste("");
                          }}
                          placeholder="40.712776"
                          value={manualLatitude}
                        />
                      </label>
                      <label>
                        <span>Longitude</span>
                        <input
                          inputMode="decimal"
                          onChange={(event) => {
                            setManualLongitude(event.target.value);
                            setManualPaste("");
                          }}
                          placeholder="-74.005974"
                          value={manualLongitude}
                        />
                      </label>
                      <label className="coordinate-paste-field">
                        <span>Or paste coordinates / Google Maps URL</span>
                        <input
                          onChange={(event) =>
                            setManualPaste(event.target.value)
                          }
                          placeholder="40.712776, -74.005974"
                          value={manualPaste}
                        />
                      </label>
                      <button className="secondary-action compact" type="submit">
                        <Crosshair size={16} />
                        Place manual pin
                      </button>
                      {selectedManualCoordinate ? (
                        <button
                          className="text-action"
                          onClick={() => {
                            setManualCoordinate(null);
                            setManualCoordinateError("");
                          }}
                          type="button"
                        >
                          Return to live location
                        </button>
                      ) : null}
                    </form>
                    <span
                      aria-live="polite"
                      className="coordinate-search-status"
                      role="status"
                    >
                      {manualCoordinateError ||
                        (selectedManualCoordinate
                          ? `Manual pin: ${formatCoordinatePair(
                              selectedManualCoordinate.latitude,
                              selectedManualCoordinate.longitude,
                            )}. Driver location is unchanged.`
                          : "")}
                    </span>
                  </div>
                  {selected.latestLocation && (
                    <div className="coordinate-strip">
                      <div className="coordinate-summary">
                        <span className="coordinate-icon" aria-hidden="true">
                          <Crosshair size={19} />
                        </span>
                        <div className="coordinate-copy">
                          <small>LATEST STATIC POINT</small>
                          <strong>
                            {formatCoordinatePair(
                              selected.latestLocation.latitude,
                              selected.latestLocation.longitude,
                            )}
                          </strong>
                          <span
                            className={
                              selected.latestLocation.queuedOffline
                                ? "is-queued"
                                : undefined
                            }
                          >
                            Recorded {ago(selected.latestLocation.capturedAt, now)}.
                            {selected.latestLocation.queuedOffline
                              ? " Captured offline and delivered after reconnecting."
                              : ""}{" "}
                            Sharing sends this saved point, not live updates.
                          </span>
                        </div>
                      </div>
                      <div
                        aria-label="Latest coordinate sharing options"
                        className="coordinate-actions"
                        role="group"
                      >
                        <button
                          className="secondary-action compact"
                          disabled={Boolean(locationAction)}
                          onClick={() => void copyCoordinates(selected)}
                          type="button"
                        >
                          {locationAction === "copy" ? (
                            <LoaderCircle
                              aria-hidden="true"
                              className="is-spinning"
                              size={16}
                            />
                          ) : (
                            <Copy aria-hidden="true" size={16} />
                          )}
                          Copy coordinates
                        </button>
                        <button
                          className="secondary-action compact"
                          disabled={Boolean(locationAction)}
                          onClick={() =>
                            void copySingleCoordinate(selected, "latitude")
                          }
                          type="button"
                        >
                          <Copy aria-hidden="true" size={16} />
                          Latitude
                        </button>
                        <button
                          className="secondary-action compact"
                          disabled={Boolean(locationAction)}
                          onClick={() =>
                            void copySingleCoordinate(selected, "longitude")
                          }
                          type="button"
                        >
                          <Copy aria-hidden="true" size={16} />
                          Longitude
                        </button>
                        <button
                          className="secondary-action compact"
                          disabled={Boolean(locationAction)}
                          onClick={() => void copyLocationDetails(selected)}
                          type="button"
                        >
                          {locationAction === "details" ? (
                            <LoaderCircle
                              aria-hidden="true"
                              className="is-spinning"
                              size={16}
                            />
                          ) : (
                            <Clipboard aria-hidden="true" size={16} />
                          )}
                          Full details
                        </button>
                        <button
                          className="secondary-action compact"
                          disabled={Boolean(locationAction)}
                          onClick={() => void shareLatestPoint(selected)}
                          type="button"
                        >
                          {locationAction === "share" ? (
                            <LoaderCircle
                              aria-hidden="true"
                              className="is-spinning"
                              size={16}
                            />
                          ) : (
                            <Share2 aria-hidden="true" size={16} />
                          )}
                          Share latest point
                        </button>
                        <a
                          className="secondary-action compact"
                          href={googleMapsSatelliteUrl(
                            selected.latestLocation.latitude,
                            selected.latestLocation.longitude,
                          )}
                          rel="noreferrer"
                          target="_blank"
                        >
                          <Satellite aria-hidden="true" size={16} />
                          Satellite
                        </a>
                      </div>
                      <span
                        aria-live="polite"
                        className="coordinate-status"
                        role="status"
                      >
                        {locationShareStatus.requestId === selected.id
                          ? locationShareStatus.message
                          : ""}
                      </span>
                    </div>
                  )}
                  <div className="location-detail">
                    <div>
                      <small>LAST UPDATE</small>
                      <strong>{selected.latestLocation ? ago(selected.latestLocation.capturedAt, now) : "Waiting"}</strong>
                    </div>
                    <div>
                      <small>ACCURACY</small>
                      <strong>{accuracy(selected.latestLocation?.accuracy)}</strong>
                    </div>
                    <div>
                      <small>SPEED</small>
                      <strong>
                        {selected.latestLocation?.speed != null
                          ? `${Math.round(selected.latestLocation.speed * 3.6)} km/h`
                          : "—"}
                      </strong>
                    </div>
                    <div>
                      <small>EXPIRES</small>
                      <strong>{new Date(selected.expiresAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</strong>
                    </div>
                  </div>
                </>
              ) : (
                <div className="empty-map">
                  <span><LocateFixed size={32} /></span>
                  <h2>Your dispatch map is ready</h2>
                  <p>Create a tracking link to see consented location updates here.</p>
                  <button className="primary-action" onClick={() => setShowCreate(true)}><Plus size={18} /> New tracking link</button>
                </div>
              )}
            </div>
          </section>
        </section>
      </main>

      {showCreate && (
        <div className="modal-layer" role="presentation" onMouseDown={(event) => {
          if (event.currentTarget === event.target) setShowCreate(false);
        }}>
          <section className="app-modal" role="dialog" aria-modal="true" aria-labelledby="create-title">
            <div className="modal-heading">
              <span className="modal-icon"><Link2 size={21} /></span>
              <div><p className="eyebrow">SECURE REQUEST</p><h2 id="create-title">Create a tracking link</h2></div>
              <button className="icon-button" onClick={() => setShowCreate(false)} aria-label="Close"><X size={19} /></button>
            </div>
            <div className="consent-note"><ShieldCheck size={18} /><p>The driver sees exactly who is requesting access and actively chooses when sharing starts.</p></div>
            <form className="create-form" onSubmit={createRequest}>
              <label>
                <span>Driver or contact name</span>
                <input required minLength={2} value={form.driverName} onChange={(event) => setForm({ ...form, driverName: event.target.value })} placeholder="e.g. Jordan Lee" autoFocus />
              </label>
              <div className="form-grid">
                <label><span>Phone (optional)</span><input value={form.driverPhone} onChange={(event) => setForm({ ...form, driverPhone: event.target.value })} placeholder="+1 555 010 1200" /></label>
                <label><span>Vehicle / unit</span><input value={form.vehicleLabel} onChange={(event) => setForm({ ...form, vehicleLabel: event.target.value })} placeholder="Van 24" /></label>
              </div>
              <label><span>Request label (optional)</span><input value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="Friday delivery route" /></label>
              <label>
                <span>Link expires after</span>
                <select value={form.expiresInHours} onChange={(event) => setForm({ ...form, expiresInHours: event.target.value })}>
                  <option value="1">1 hour</option>
                  <option value="4">4 hours</option>
                  <option value="8">8 hours</option>
                  <option value="24">24 hours</option>
                  <option value="72">3 days</option>
                  <option value="168">7 days</option>
                </select>
              </label>
              {formError && <p className="form-error" role="alert"><AlertCircle size={16} /> {formError}</p>}
              <div className="modal-actions">
                <button className="secondary-action" type="button" onClick={() => setShowCreate(false)}>Cancel</button>
                <button className="primary-action" disabled={creating} type="submit">
                  {creating ? <LoaderCircle size={18} className="is-spinning" /> : <Link2 size={18} />}
                  {creating ? "Creating…" : "Create & share secure link"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {createdLink && (
        <div className="modal-layer">
          <section className="app-modal success-modal" role="dialog" aria-modal="true" aria-labelledby="ready-title">
            <span className="success-check"><Check size={28} /></span>
            <p className="eyebrow">LINK READY</p>
            <h2 id="ready-title">Send it to the driver.</h2>
            <p>
              Share or copy this private, expiring link now. For security, it
              cannot be recovered after you close this window.
            </p>
            <label className="copy-field">
              <span className="sr-only">Tracking link</span>
              <input readOnly value={createdLink} />
              <button onClick={copyLink}>{copied ? <Check size={18} /> : <Copy size={18} />}{copied ? "Copied" : "Copy"}</button>
            </label>
            <TrackingShareCard
              onShared={() => {
                if (createdRequestId) void markLinkSent(createdRequestId);
              }}
              url={createdLink}
            />
            <div className="share-guidance">
              <Clipboard size={18} />
              <span>Paste it into SMS, WhatsApp, email, or your dispatch message.</span>
            </div>
            <button className="primary-action full" onClick={() => {
              setCreatedLink("");
              setCreatedRequestId("");
              setShowCreate(false);
            }}>
              View dispatch <ChevronRight size={18} />
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
