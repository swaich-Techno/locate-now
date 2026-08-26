"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import {
  ArrowLeft,
  Check,
  CircleStop,
  Clock3,
  Copy,
  Crosshair,
  ExternalLink,
  Link2,
  LoaderCircle,
  LockKeyhole,
  MapPin,
  Radio,
  ShieldCheck,
  Smartphone,
} from "lucide-react";

type ApiEnvelope<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code?: string; message: string } };

type DemoLocation = {
  latitude: number;
  longitude: number;
  accuracy: number;
  capturedAt: string;
  receivedAt: string;
  secondsSinceUpdate: number;
};

type DemoSession = {
  status:
    | "CREATED"
    | "OPENED"
    | "CONSENT_REQUESTED"
    | "LOCATION_RECEIVED"
    | "DECLINED"
    | "STOPPED"
    | "ENDED"
    | "EXPIRED"
    | "ERROR";
  connectionState: "LIVE" | "DELAYED" | "OFFLINE" | null;
  expiresAt: string;
  remainingSeconds: number;
  location: DemoLocation | null;
};

type DemoAccess = {
  senderToken: string;
  recipientUrl: string;
};

const TERMINAL_STATES = new Set([
  "DECLINED",
  "STOPPED",
  "ENDED",
  "EXPIRED",
  "ERROR",
]);

export function DemoClient() {
  const [access, setAccess] = useState<DemoAccess | null>(null);
  const [session, setSession] = useState<DemoSession | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState<"link" | "coordinates" | "map" | null>(
    null,
  );
  const sessionStatus = session?.status;

  const loadSenderSession = useCallback(async (senderToken: string) => {
    try {
      const response = await fetch(`/api/demo/sender/${senderToken}`, {
        cache: "no-store",
      });
      const payload = (await response.json()) as ApiEnvelope<{
        session: DemoSession;
      }>;
      if (!payload.ok) {
        setError(payload.error.message);
        return;
      }
      setError("");
      setSession(payload.data.session);
    } catch {
      setError("The demo status could not be refreshed.");
    }
  }, []);

  useEffect(() => {
    if (!access || (sessionStatus && TERMINAL_STATES.has(sessionStatus))) return;
    const refreshTimer = window.setTimeout(() => {
      void loadSenderSession(access.senderToken);
    }, 0);
    const timer = window.setInterval(() => {
      void loadSenderSession(access.senderToken);
    }, 3_000);
    return () => {
      window.clearTimeout(refreshTimer);
      window.clearInterval(timer);
    };
  }, [access, loadSenderSession, sessionStatus]);

  async function startDemo() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/demo/sessions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const payload = (await response.json()) as ApiEnvelope<{
        senderToken: string;
        recipientPath: string;
        expiresAt: string;
      }>;
      if (!payload.ok) {
        setError(payload.error.message);
        return;
      }
      setAccess({
        senderToken: payload.data.senderToken,
        recipientUrl: new URL(
          payload.data.recipientPath,
          window.location.origin,
        ).toString(),
      });
      setSession({
        status: "CREATED",
        connectionState: null,
        expiresAt: payload.data.expiresAt,
        remainingSeconds: 15 * 60,
        location: null,
      });
    } catch {
      setError("A secure demo link could not be created. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function copyValue(
    value: string,
    kind: "link" | "coordinates" | "map",
  ) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
      window.setTimeout(() => setCopied(null), 2_000);
    } catch {
      setCopied(null);
    }
  }

  async function endDemo() {
    if (!access) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/demo/sender/${access.senderToken}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "END" }),
      });
      const payload = (await response.json()) as ApiEnvelope<{
        session: DemoSession;
      }>;
      if (!payload.ok) {
        setError(payload.error.message);
        return;
      }
      setSession(payload.data.session);
      setError("");
    } catch {
      setError("The demo could not be ended. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const location = session?.location ?? null;
  const coordinates = location
    ? `${location.latitude.toFixed(6)}, ${location.longitude.toFixed(6)}`
    : "";
  const mapUrl = location
    ? `https://www.google.com/maps?q=${location.latitude},${location.longitude}`
    : "";
  const displayState = session?.connectionState ?? session?.status ?? "CREATED";
  const presentation = {
    CREATED: {
      title: "Link created",
      body: "Send the QR code or temporary link to the driver. No location permission has been requested yet.",
    },
    OPENED: {
      title: "Driver opened the link",
      body: "The driver can review the purpose and choose whether to share a location.",
    },
    CONSENT_REQUESTED: {
      title: "Consent requested",
      body: "The driver chose Share My Location and is responding to the browser permission prompt.",
    },
    LOCATION_RECEIVED: {
      title: "Location received",
      body: "The driver’s latest consented coordinates are available below.",
    },
    LIVE: {
      title: "Location is live",
      body: "The driver’s latest consented coordinates are current.",
    },
    DELAYED: {
      title: "Location is delayed",
      body: "The last update is older than 30 seconds. Keep the driver page open for another reading.",
    },
    OFFLINE: {
      title: "Driver appears offline",
      body: "The last update is older than two minutes or the driver has lost connectivity.",
    },
    DECLINED: {
      title: "Driver declined",
      body: "No location is available and this temporary link cannot be reused.",
    },
    STOPPED: {
      title: "Sharing stopped",
      body: "The driver stopped sharing. The demo coordinates were cleared.",
    },
    ENDED: {
      title: "Demo ended",
      body: "The sender ended this session and its temporary coordinates were cleared.",
    },
    EXPIRED: {
      title: "Demo expired",
      body: "This 15-minute link is closed and its temporary location was cleared.",
    },
    ERROR: {
      title: "Demo unavailable",
      body: "This temporary session is closed.",
    },
  }[displayState];
  const canEnd = Boolean(
    session && !TERMINAL_STATES.has(session.status),
  );

  return (
    <main className="demo-shell">
      <header className="demo-topbar">
        <Link href="/" className="demo-back-link">
          <ArrowLeft aria-hidden="true" size={17} />
          Back to Locate Now
        </Link>
        <span>
          <ShieldCheck aria-hidden="true" size={16} />
          Consent-first two-device demo
        </span>
      </header>

      <section className="demo-intro">
        <p className="eyebrow">LIVE TWO-DEVICE DEMO</p>
        <h1>Send one temporary link. Receive exact coordinates.</h1>
        <p>
          Start a 15-minute session, send the link to another phone, and watch
          consented coordinates arrive here. Do not use a real person’s precise
          location for testing.
        </p>
      </section>

      <section className="demo-grid" aria-label="Locate Now live demonstration">
        <article className="demo-dispatch-card">
          <div className="demo-card-heading">
            <span><Link2 aria-hidden="true" size={21} /></span>
            <div>
              <p className="eyebrow">SENDER</p>
              <h2>Driver share link</h2>
            </div>
          </div>

          {access ? (
            <>
              <div className="demo-qr">
                <QRCodeSVG
                  aria-label="QR code for the temporary driver demo link"
                  bgColor="#ffffff"
                  fgColor="#0f766e"
                  level="M"
                  marginSize={2}
                  size={196}
                  value={access.recipientUrl}
                />
              </div>
              <p className="demo-link-value">{access.recipientUrl}</p>
              <button
                className="ln-button ln-button-secondary full"
                onClick={() => void copyValue(access.recipientUrl, "link")}
                type="button"
              >
                {copied === "link" ? <Check size={18} /> : <Copy size={18} />}
                {copied === "link" ? "Driver link copied" : "Copy driver link"}
              </button>
              <p className="demo-safety-note">
                <LockKeyhole aria-hidden="true" size={16} />
                High-entropy sender and driver tokens are stored only as hashes.
                This session expires automatically.
              </p>
            </>
          ) : (
            <div className="demo-start-panel">
              <Smartphone aria-hidden="true" size={42} />
              <p>Create an isolated link for one sender and one driver.</p>
              <button
                className="ln-button ln-button-primary full"
                disabled={busy}
                onClick={() => void startDemo()}
                type="button"
              >
                {busy ? <LoaderCircle className="is-spinning" size={18} /> : <Radio size={18} />}
                Start Live Demo
              </button>
            </div>
          )}
        </article>

        <article className="demo-driver-card" aria-live="polite">
          <div className="demo-requester">
            <span><Crosshair aria-hidden="true" size={21} /></span>
            <div>
              <small>SENDER STATUS</small>
              <strong>Locate Now Demo</strong>
            </div>
            <ShieldCheck aria-label="Temporary secure session" size={19} />
          </div>

          <dl className="demo-context">
            <div><dt>SESSION</dt><dd>{access ? "ACTIVE DEMO" : "NOT STARTED"}</dd></div>
            <div><dt>EXPIRES</dt><dd>{session ? `${Math.ceil(session.remainingSeconds / 60)} min` : "15 min"}</dd></div>
            <div><dt>LOCATION HISTORY</dt><dd>Latest only</dd></div>
          </dl>

          <div className={`demo-state state-${displayState.toLowerCase()}`}>
            <span className="demo-state-icon">
              {busy ? (
                <LoaderCircle aria-hidden="true" className="is-spinning" size={28} />
              ) : location ? (
                <Radio aria-hidden="true" size={28} />
              ) : (
                <MapPin aria-hidden="true" size={28} />
              )}
            </span>
            <p className="eyebrow">{access ? displayState : "READY"}</p>
            <h2>{access ? presentation.title : "Ready to start"}</h2>
            <p>
              {access
                ? presentation.body
                : "Create a demo session, then open its driver link on another device."}
            </p>

            {location ? (
              <>
                <dl className="demo-reading">
                  <div><dt>LATITUDE</dt><dd>{location.latitude.toFixed(6)}</dd></div>
                  <div><dt>LONGITUDE</dt><dd>{location.longitude.toFixed(6)}</dd></div>
                  <div><dt>GPS ACCURACY</dt><dd>±{Math.round(location.accuracy)} m</dd></div>
                  <div><dt>UPDATED</dt><dd>{location.secondsSinceUpdate}s ago</dd></div>
                </dl>
                <div className="demo-map-actions">
                  <a className="track-map-link" href={mapUrl} target="_blank" rel="noreferrer">
                    Open Map <ExternalLink size={16} />
                  </a>
                  <button className="track-map-link" onClick={() => void copyValue(coordinates, "coordinates")} type="button">
                    {copied === "coordinates" ? <Check size={16} /> : <Copy size={16} />}
                    {copied === "coordinates" ? "Coordinates copied" : "Copy Coordinates"}
                  </button>
                  <button className="track-map-link" onClick={() => void copyValue(mapUrl, "map")} type="button">
                    {copied === "map" ? <Check size={16} /> : <Link2 size={16} />}
                    {copied === "map" ? "Map link copied" : "Copy Map Link"}
                  </button>
                </div>
              </>
            ) : null}

            {canEnd ? (
              <button className="track-stop" disabled={busy} onClick={() => void endDemo()} type="button">
                <CircleStop size={19} /> End Demo
              </button>
            ) : null}
            {access && session && TERMINAL_STATES.has(session.status) ? (
              <button className="track-primary" disabled={busy} onClick={() => void startDemo()} type="button">
                <Radio size={19} /> Start Another Demo
              </button>
            ) : null}
            {error ? <p className="form-error" role="alert">{error}</p> : null}
          </div>

          <footer className="demo-driver-footer">
            <span><Clock3 size={16} /> 15-minute expiry</span>
            <span><LockKeyhole size={16} /> No permanent history</span>
          </footer>
        </article>
      </section>
    </main>
  );
}
