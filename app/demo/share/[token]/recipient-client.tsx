"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Check,
  CircleStop,
  Clock3,
  Crosshair,
  ExternalLink,
  Link2,
  LoaderCircle,
  LocateFixed,
  MapPin,
  Radio,
  ShieldCheck,
  Signal,
  SignalZero,
} from "lucide-react";
import {
  type AdaptiveTrackingReading,
  shouldDeliverTrackingReading,
} from "@/lib/tracking-adaptive";

type ApiEnvelope<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code?: string; message: string } };

type DemoRequest = {
  companyName: string;
  purpose: string;
  temporaryNotice: string;
  status: string;
  expiresAt: string;
};

type DemoReading = AdaptiveTrackingReading;

type RecipientState =
  | "loading"
  | "ready"
  | "locating"
  | "sharing"
  | "offline"
  | "declined"
  | "stopped"
  | "ended"
  | "expired"
  | "unavailable"
  | "error";

function browserDeviceId(token: string): string {
  const key = `locate-now-demo-device-${token.slice(0, 12)}`;
  try {
    const current = sessionStorage.getItem(key);
    if (current) return current;
    const created = crypto.randomUUID();
    sessionStorage.setItem(key, created);
    return created;
  } catch {
    return crypto.randomUUID();
  }
}

function stateForApiCode(code?: string): RecipientState {
  if (code === "DEMO_LINK_EXPIRED") return "expired";
  if (code === "DEMO_LINK_ENDED") return "ended";
  if (code === "DEMO_SHARING_STOPPED") return "stopped";
  if (code === "DEMO_SHARING_DECLINED") return "declined";
  return "error";
}

export function DemoRecipientClient({ token }: { token: string }) {
  const [request, setRequest] = useState<DemoRequest | null>(null);
  const [state, setState] = useState<RecipientState>("loading");
  const [error, setError] = useState("");
  const [reading, setReading] = useState<DemoReading | null>(null);
  const [online, setOnline] = useState(true);
  const [copied, setCopied] = useState(false);
  const deviceIdRef = useRef("");
  const watchRef = useRef<number | null>(null);
  const sharingRef = useRef(false);
  const sendingRef = useRef(false);
  const latestReadingRef = useRef<DemoReading | null>(null);
  const lastDeliveredRef = useRef<DemoReading | null>(null);

  const stopWatcher = useCallback(() => {
    if (watchRef.current !== null) {
      navigator.geolocation.clearWatch(watchRef.current);
      watchRef.current = null;
    }
  }, []);

  const closeForApiError = useCallback(
    (code: string | undefined, message: string) => {
      sharingRef.current = false;
      stopWatcher();
      setError(message);
      setState(stateForApiCode(code));
    },
    [stopWatcher],
  );

  const sendAction = useCallback(
    async (action: "REQUEST_CONSENT" | "DECLINE" | "STOP") => {
      try {
        const response = await fetch(`/api/demo/recipient/${token}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action,
            deviceId: deviceIdRef.current,
          }),
        });
        const payload = (await response.json()) as ApiEnvelope<{
          status: string;
        }>;
        if (!payload.ok) {
          closeForApiError(payload.error.code, payload.error.message);
          return false;
        }
        setError("");
        return true;
      } catch {
        setError("The demo action could not be sent. Check your connection.");
        setState("error");
        return false;
      }
    },
    [closeForApiError, token],
  );

  const deliverReading = useCallback(
    async (nextReading: DemoReading, reconnected = false) => {
      latestReadingRef.current = nextReading;
      if (!sharingRef.current) return;
      if (!navigator.onLine) {
        setOnline(false);
        setState("offline");
        return;
      }
      if (
        sendingRef.current ||
        !shouldDeliverTrackingReading({
          current: nextReading,
          lastDelivered: lastDeliveredRef.current,
          reconnected,
        })
      ) {
        return;
      }

      sendingRef.current = true;
      try {
        const response = await fetch(`/api/demo/recipient/${token}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            deviceId: deviceIdRef.current,
            clientEventId: crypto.randomUUID(),
            latitude: nextReading.latitude,
            longitude: nextReading.longitude,
            accuracy: nextReading.accuracy,
            capturedAt: nextReading.capturedAt,
          }),
        });
        const payload = (await response.json()) as ApiEnvelope<{
          delivered: boolean;
        }>;
        if (!payload.ok) {
          closeForApiError(payload.error.code, payload.error.message);
          return;
        }
        lastDeliveredRef.current = nextReading;
        setReading(nextReading);
        setError("");
        setState("sharing");
      } catch {
        setState(navigator.onLine ? "error" : "offline");
        setError(
          navigator.onLine
            ? "The location update could not be delivered."
            : "Connection lost. Keep this page open to retry.",
        );
      } finally {
        sendingRef.current = false;
      }
    },
    [closeForApiError, token],
  );

  useEffect(() => {
    deviceIdRef.current = browserDeviceId(token);
    const connectionTimer = window.setTimeout(() => {
      setOnline(navigator.onLine);
    }, 0);
    void fetch(`/api/demo/recipient/${token}`, { cache: "no-store" })
      .then(async (response) => {
        const payload = (await response.json()) as ApiEnvelope<{
          request: DemoRequest;
        }>;
        if (!payload.ok) {
          closeForApiError(payload.error.code, payload.error.message);
          return;
        }
        setRequest(payload.data.request);
        setError("");
        setState("ready");
      })
      .catch(() => {
        setError("This temporary demo request could not be loaded.");
        setState("error");
      });

    return () => {
      window.clearTimeout(connectionTimer);
      sharingRef.current = false;
      stopWatcher();
    };
  }, [closeForApiError, stopWatcher, token]);

  useEffect(() => {
    const handleOnline = () => {
      setOnline(true);
      const latest = latestReadingRef.current;
      if (sharingRef.current && latest) {
        void deliverReading(latest, true);
      }
    };
    const handleOffline = () => {
      setOnline(false);
      if (sharingRef.current) setState("offline");
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [deliverReading]);

  async function startSharing() {
    if (!("geolocation" in navigator)) {
      setState("unavailable");
      return;
    }
    stopWatcher();
    setError("");
    sharingRef.current = true;
    if (!(await sendAction("REQUEST_CONSENT"))) {
      sharingRef.current = false;
      return;
    }

    setState("locating");
    watchRef.current = navigator.geolocation.watchPosition(
      (position) => {
        void deliverReading({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
          speed: position.coords.speed,
          capturedAt: position.timestamp,
        });
      },
      (geoError) => {
        sharingRef.current = false;
        stopWatcher();
        if (geoError.code === geoError.PERMISSION_DENIED) {
          void sendAction("DECLINE").then((sent) => {
            if (sent) setState("declined");
          });
          return;
        }
        setError("The browser could not provide a location.");
        setState("unavailable");
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
    );
  }

  async function declineSharing() {
    sharingRef.current = false;
    stopWatcher();
    if (await sendAction("DECLINE")) setState("declined");
  }

  async function stopSharing() {
    sharingRef.current = false;
    stopWatcher();
    if (await sendAction("STOP")) {
      setReading(null);
      latestReadingRef.current = null;
      setState("stopped");
    }
  }

  const mapUrl = reading
    ? `https://www.google.com/maps?q=${reading.latitude},${reading.longitude}`
    : "";

  async function copyMapLink() {
    if (!mapUrl) return;
    try {
      await navigator.clipboard.writeText(mapUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2_000);
    } catch {
      setCopied(false);
    }
  }

  const presentation = {
    loading: {
      kicker: "LOADING",
      title: "Opening temporary request",
      body: "Checking this secure demo link.",
      icon: LoaderCircle,
    },
    ready: {
      kicker: "YOUR CHOICE",
      title: "Share your location with Locate Now Demo?",
      body: "Your browser will request precise location only after you press Share My Location.",
      icon: ShieldCheck,
    },
    locating: {
      kicker: "CONSENT REQUESTED",
      title: "Waiting for your browser",
      body: "Choose Allow if you want to send your coordinates for this temporary demo.",
      icon: Crosshair,
    },
    sharing: {
      kicker: "LOCATION SHARED",
      title: "Your coordinates are live",
      body: "The sender can view the latest reading and open or copy its map link.",
      icon: Radio,
    },
    offline: {
      kicker: "OFFLINE",
      title: "Connection lost",
      body: "Keep this page open. Locate Now will send the latest reading when connectivity returns.",
      icon: SignalZero,
    },
    declined: {
      kicker: "DECLINED",
      title: "Location not shared",
      body: "No location is available and this temporary link cannot be reused.",
      icon: AlertTriangle,
    },
    stopped: {
      kicker: "STOPPED",
      title: "Sharing stopped",
      body: "The temporary location was cleared and this link cannot restart sharing.",
      icon: CircleStop,
    },
    ended: {
      kicker: "ENDED",
      title: "The sender ended this demo",
      body: "No more location updates can be sent through this link.",
      icon: CircleStop,
    },
    expired: {
      kicker: "EXPIRED",
      title: "This demo link expired",
      body: "Demo links close after 15 minutes and cannot be reused.",
      icon: Clock3,
    },
    unavailable: {
      kicker: "UNAVAILABLE",
      title: "Location is unavailable",
      body: "No coordinates were sent. Check browser location settings if you want to try again.",
      icon: AlertTriangle,
    },
    error: {
      kicker: "DEMO UNAVAILABLE",
      title: "This request could not continue",
      body: error || "Refresh the page or ask the sender for a new demo link.",
      icon: AlertTriangle,
    },
  }[state];
  const StateIcon = presentation.icon;
  const canChoose = state === "ready" || state === "unavailable";
  const canStop = ["locating", "sharing", "offline"].includes(state);

  return (
    <main className="track-shell">
      <section className="track-card" aria-labelledby="demo-recipient-title">
        <header className="track-header">
          <Link className="track-brand" href="/" aria-label="Locate Now home">
            <span><LocateFixed size={22} /></span><strong>Locate Now</strong>
          </Link>
          <span className="track-test-pill">
            <Radio size={13} aria-hidden="true" /> Temporary demo
          </span>
        </header>

        <div className="track-requester">
          <div className="track-request-label">
            <p className="eyebrow">LIVE LOCATION DEMO</p>
            <span className="track-test-pill">
              <ShieldCheck size={13} aria-hidden="true" /> Consent required
            </span>
          </div>
          <h1 id="demo-recipient-title">
            Location requested by <span>{request?.companyName ?? "Locate Now Demo"}</span>
          </h1>
          <div className="track-request-reason">
            <small>REASON FOR LOCATION</small>
            <strong>{request?.purpose ?? "Loading request purpose…"}</strong>
          </div>
          <div className="track-assignment">
            <div>
              <small>SESSION EXPIRATION</small>
              <strong>
                {request
                  ? new Date(request.expiresAt).toLocaleTimeString([], {
                      hour: "numeric",
                      minute: "2-digit",
                    })
                  : "15 minutes"}
              </strong>
            </div>
            <div>
              <small>LOCATION STORAGE</small>
              <strong>Latest reading only</strong>
            </div>
          </div>
        </div>

        <div className="privacy-disclosure">
          <ShieldCheck size={20} />
          <div>
            <strong>You control location sharing</strong>
            <p>
              {request?.temporaryNotice ??
                "This consent-only demo is temporary and stores no permanent location history."}
            </p>
          </div>
        </div>

        <section className={`track-state state-${state}`} aria-live="polite">
          <div className="track-state-icon">
            <StateIcon
              size={28}
              className={state === "loading" || state === "locating" ? "is-spinning" : ""}
            />
            {(state === "sharing" || state === "locating") ? <i /> : null}
          </div>
          <p className="track-state-kicker">{presentation.kicker}</p>
          <h2>{presentation.title}</h2>
          <p>{presentation.body}</p>

          {reading ? (
            <div className="track-reading">
              <div><span><MapPin size={16} />Coordinates</span><strong>{reading.latitude.toFixed(6)}, {reading.longitude.toFixed(6)}</strong></div>
              <div><span><Crosshair size={16} />Accuracy</span><strong>±{Math.round(reading.accuracy)} m</strong></div>
              <div><span><Clock3 size={16} />Captured</span><strong>{new Date(reading.capturedAt).toLocaleTimeString()}</strong></div>
            </div>
          ) : null}

          {canChoose ? (
            <>
              <button className="track-primary" onClick={() => void startSharing()} type="button">
                <Crosshair size={20} /> Share My Location
              </button>
              <button className="track-stop" onClick={() => void declineSharing()} type="button">
                Decline
              </button>
            </>
          ) : null}
          {canStop ? (
            <button className="track-stop" onClick={() => void stopSharing()} type="button">
              <CircleStop size={19} /> Stop Sharing
            </button>
          ) : null}
          {reading ? (
            <div className="demo-map-actions">
              <a className="track-map-link" href={mapUrl} target="_blank" rel="noreferrer">
                Open Map <ExternalLink size={16} />
              </a>
              <button className="track-map-link" onClick={() => void copyMapLink()} type="button">
                {copied ? <Check size={16} /> : <Link2 size={16} />}
                {copied ? "Map link copied" : "Copy Map Link"}
              </button>
            </div>
          ) : null}
          {error && state !== "error" ? <p className="form-error" role="alert">{error}</p> : null}
        </section>

        <footer className="track-footer">
          <span className={online ? "is-online" : "is-offline"}>
            {online ? <Signal size={16} /> : <SignalZero size={16} />}
            {online ? "Connected" : "Offline"}
          </span>
          <span><ShieldCheck size={16} /> No login required</span>
        </footer>
      </section>
    </main>
  );
}
