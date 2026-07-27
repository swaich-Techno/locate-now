"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  BatteryMedium,
  Check,
  ChevronDown,
  CircleStop,
  Clock3,
  Crosshair,
  ExternalLink,
  Languages,
  LocateFixed,
  LoaderCircle,
  MapPin,
  Navigation,
  Radio,
  RefreshCw,
  ShieldCheck,
  Signal,
  SignalZero,
} from "lucide-react";

type ApiEnvelope<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code?: string; message: string } };

type Assignment = {
  title: string;
  driverName: string;
  vehicleLabel: string;
  companyName: string;
  isTest: boolean;
  expiresAt: string;
  status: string;
};

type Reading = {
  deviceId: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  altitude: number | null;
  heading: number | null;
  speed: number | null;
  capturedAt: number;
  queuedOffline: boolean;
  sequence: number;
};

type TrackState =
  | "loading"
  | "ready"
  | "locating"
  | "sharing"
  | "queued"
  | "paused"
  | "denied"
  | "unavailable"
  | "closed"
  | "error";

const copy = {
  en: {
    consent: "You decide when sharing starts and stops.",
    intro: "Share your live location with",
    disclosure:
      "Locate Now will send your GPS position only while this page remains open and sharing is active.",
    readyTitle: "Ready when you are.",
    readyBody: "Tap start, approve location access, and keep this page open during your route.",
    locatingTitle: "Finding your precise position…",
    locatingBody: "This can take a few seconds, especially indoors.",
    sharingTitle: "Live location is sharing.",
    sharingBody: "Verified updates are being delivered securely.",
    queuedTitle: "Updates are queued.",
    queuedBody: "Keep this page open. We will deliver them when your connection returns.",
    deniedTitle: "Location access is blocked.",
    deniedBody: "Allow Precise Location for this browser, then try again.",
    unavailableTitle: "Location is unavailable.",
    unavailableBody: "Move near a window or outdoors, then try again.",
    closedTitle: "This tracking request has ended.",
    closedBody: "No more location updates can be sent with this link.",
    start: "Start live sharing",
    retry: "Try again",
    stop: "End sharing",
    map: "Open in Maps",
    accuracy: "Accuracy",
    lastUpdate: "Last update",
    speed: "Speed",
    expires: "Link expires",
    foreground: "Keep this page open",
    foregroundBody: "Mobile browsers may pause GPS after the screen locks or the app moves to the background.",
    secure: "Encrypted in transit",
    online: "Online",
    offline: "Offline",
    language: "Language",
  },
  es: {
    consent: "Tú decides cuándo comienza y termina el uso compartido.",
    intro: "Comparte tu ubicación en vivo con",
    disclosure:
      "Locate Now enviará tu posición GPS solo mientras esta página esté abierta y el uso compartido esté activo.",
    readyTitle: "Listo cuando tú lo estés.",
    readyBody: "Pulsa iniciar, permite la ubicación y mantén esta página abierta durante tu ruta.",
    locatingTitle: "Buscando tu posición precisa…",
    locatingBody: "Puede tardar unos segundos, especialmente en interiores.",
    sharingTitle: "Tu ubicación se está compartiendo.",
    sharingBody: "Las actualizaciones verificadas se envían de forma segura.",
    queuedTitle: "Las actualizaciones están en espera.",
    queuedBody: "Mantén esta página abierta. Las enviaremos cuando vuelva la conexión.",
    deniedTitle: "El acceso a la ubicación está bloqueado.",
    deniedBody: "Permite la ubicación precisa para este navegador e inténtalo de nuevo.",
    unavailableTitle: "La ubicación no está disponible.",
    unavailableBody: "Acércate a una ventana o sal al exterior e inténtalo de nuevo.",
    closedTitle: "Esta solicitud de seguimiento ha terminado.",
    closedBody: "Este enlace ya no puede enviar actualizaciones de ubicación.",
    start: "Comenzar a compartir",
    retry: "Intentar de nuevo",
    stop: "Finalizar",
    map: "Abrir en Mapas",
    accuracy: "Precisión",
    lastUpdate: "Última actualización",
    speed: "Velocidad",
    expires: "El enlace vence",
    foreground: "Mantén esta página abierta",
    foregroundBody: "El navegador puede pausar el GPS si bloqueas la pantalla o cambias de aplicación.",
    secure: "Cifrado en tránsito",
    online: "En línea",
    offline: "Sin conexión",
    language: "Idioma",
  },
} as const;

const DEVICE_KEY = "locate-now-device-id";

function deviceId() {
  try {
    const current = localStorage.getItem(DEVICE_KEY);
    if (current) return current;
    const created = crypto.randomUUID();
    localStorage.setItem(DEVICE_KEY, created);
    return created;
  } catch {
    return crypto.randomUUID();
  }
}

function formatAccuracy(value?: number) {
  if (value === undefined) return "—";
  return value < 1000 ? `±${Math.round(value)} m` : `±${(value / 1000).toFixed(1)} km`;
}

export function TrackingClient({ token }: { token: string }) {
  const [language, setLanguage] = useState<"en" | "es">(() =>
    typeof navigator !== "undefined" && navigator.language.toLowerCase().startsWith("es")
      ? "es"
      : "en",
  );
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [state, setState] = useState<TrackState>("loading");
  const [error, setError] = useState("");
  const [reading, setReading] = useState<Reading | null>(null);
  const [online, setOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  const [sentCount, setSentCount] = useState(0);
  const watchRef = useRef<number | null>(null);
  const sequenceRef = useRef(0);
  const deviceRef = useRef("");
  const lastSentRef = useRef(0);
  const bestAccuracyRef = useRef(Number.POSITIVE_INFINITY);
  const stateRef = useRef<TrackState>("loading");
  const c = copy[language];
  const queueKey = `locate-now-queue-${token.slice(0, 12)}`;
  const sequenceKey = `locate-now-sequence-${token.slice(0, 12)}`;

  const changeState = useCallback((next: TrackState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const readQueue = useCallback((): Reading[] => {
    try {
      const value = JSON.parse(localStorage.getItem(queueKey) ?? "[]");
      return Array.isArray(value) ? value : [];
    } catch {
      return [];
    }
  }, [queueKey]);

  const clearQueue = useCallback(() => {
    try {
      localStorage.removeItem(queueKey);
    } catch {
      // Clearing the active watch still stops new readings if storage is unavailable.
    }
  }, [queueKey]);

  const saveQueue = useCallback((payload: Reading) => {
    if (stateRef.current === "closed") return;
    try {
      const queue = readQueue();
      queue.push({ ...payload, queuedOffline: true });
      localStorage.setItem(queueKey, JSON.stringify(queue.slice(-100)));
    } catch {
      // The visible offline state is still accurate if storage is unavailable.
    }
  }, [queueKey, readQueue]);

  const sendReading = useCallback(async (payload: Reading, fromQueue = false) => {
    try {
      const response = await fetch(`/api/track/${token}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...payload, queuedOffline: fromQueue || payload.queuedOffline }),
      });
      const result = (await response.json()) as ApiEnvelope<{ delivered: boolean }>;
      if (!result.ok) {
        if (response.status === 410 || response.status === 404) {
          if (watchRef.current !== null) {
            navigator.geolocation.clearWatch(watchRef.current);
            watchRef.current = null;
          }
          try {
            localStorage.removeItem(queueKey);
          } catch {
            // The tracking watch is still stopped if storage is unavailable.
          }
          changeState("closed");
        }
        throw new Error(result.error.message);
      }
      setSentCount((count) => count + 1);
      if (stateRef.current !== "paused" && stateRef.current !== "closed") changeState("sharing");
      return true;
    } catch (sendError) {
      if (!fromQueue && stateRef.current !== "closed") {
        saveQueue(payload);
        changeState("queued");
      }
      setError(sendError instanceof Error ? sendError.message : "Could not deliver this update.");
      return false;
    }
  }, [changeState, queueKey, saveQueue, token]);

  const flushQueue = useCallback(async () => {
    const sharingEnded = () => stateRef.current === "closed";
    if (sharingEnded()) {
      clearQueue();
      return;
    }
    if (!navigator.onLine) return;
    const queue = readQueue();
    if (!queue.length) return;
    const remaining: Reading[] = [];
    for (const payload of queue) {
      if (sharingEnded()) break;
      const delivered = await sendReading(payload, true);
      if (!delivered && !sharingEnded()) {
        remaining.push(payload);
      }
      if (sharingEnded()) break;
    }
    try {
      if (sharingEnded()) {
        localStorage.removeItem(queueKey);
      } else {
        localStorage.setItem(queueKey, JSON.stringify(remaining));
      }
    } catch {
      // Ignore unavailable storage.
    }
  }, [clearQueue, queueKey, readQueue, sendReading]);

  useEffect(() => {
    deviceRef.current = deviceId();
    try {
      const storedSequence = Number(localStorage.getItem(sequenceKey) ?? 0);
      sequenceRef.current =
        Number.isSafeInteger(storedSequence) && storedSequence >= 0
          ? storedSequence
          : 0;
    } catch {
      sequenceRef.current = 0;
    }
    if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js");

    void fetch(`/api/track/${token}`, { cache: "no-store" })
      .then(async (response) => {
        const payload = (await response.json()) as ApiEnvelope<{ request: Assignment }>;
        if (!payload.ok) {
          if ([404, 410].includes(response.status)) changeState("closed");
          throw new Error(payload.error.message);
        }
        setAssignment(payload.data.request);
        changeState("ready");
      })
      .catch((loadError) => {
        setError(loadError instanceof Error ? loadError.message : "This link could not be opened.");
        if (stateRef.current !== "closed") changeState("error");
      });

    const handleOnline = () => {
      setOnline(true);
      if (stateRef.current !== "closed") void flushQueue();
    };
    const handleOffline = () => setOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current);
    };
  }, [changeState, flushQueue, sequenceKey, token]);

  function startSharing() {
    if (!("geolocation" in navigator)) {
      changeState("unavailable");
      return;
    }
    if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current);
    bestAccuracyRef.current = Number.POSITIVE_INFINITY;
    lastSentRef.current = 0;
    changeState("locating");
    setError("");

    watchRef.current = navigator.geolocation.watchPosition(
      (position) => {
        const now = Date.now();
        const improvedBy = bestAccuracyRef.current - position.coords.accuracy;
        const shouldSend =
          lastSentRef.current === 0 ||
          now - lastSentRef.current >= 10_000 ||
          improvedBy >= 10;
        if (!shouldSend) return;
        bestAccuracyRef.current = Math.min(bestAccuracyRef.current, position.coords.accuracy);
        lastSentRef.current = now;
        sequenceRef.current = Math.max(sequenceRef.current + 1, now);
        try {
          localStorage.setItem(sequenceKey, String(sequenceRef.current));
        } catch {
          // The timestamp floor still avoids resetting to a low sequence in this session.
        }
        const payload: Reading = {
          deviceId: deviceRef.current,
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
          altitude: position.coords.altitude,
          heading: position.coords.heading,
          speed: position.coords.speed,
          capturedAt: position.timestamp,
          queuedOffline: !navigator.onLine,
          sequence: sequenceRef.current,
        };
        setReading(payload);
        if (navigator.onLine) void sendReading(payload);
        else {
          saveQueue(payload);
          changeState("queued");
        }
      },
      (geoError) => {
        changeState(geoError.code === geoError.PERMISSION_DENIED ? "denied" : "unavailable");
        setError(geoError.message);
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
    );
  }

  async function stopSharing() {
    changeState("closed");
    clearQueue();
    if (watchRef.current !== null) {
      navigator.geolocation.clearWatch(watchRef.current);
      watchRef.current = null;
    }
    try {
      await fetch(`/api/track/${token}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "COMPLETE" }),
      });
    } catch {
      // Sharing has still stopped locally and queued coordinates stay discarded.
    }
  }

  const presentation = {
    loading: { title: "Opening secure request…", body: "Verifying this tracking link.", icon: LoaderCircle },
    ready: { title: c.readyTitle, body: c.readyBody, icon: ShieldCheck },
    locating: { title: c.locatingTitle, body: c.locatingBody, icon: Crosshair },
    sharing: { title: c.sharingTitle, body: c.sharingBody, icon: Radio },
    queued: { title: c.queuedTitle, body: c.queuedBody, icon: SignalZero },
    paused: { title: c.readyTitle, body: c.readyBody, icon: MapPin },
    denied: { title: c.deniedTitle, body: c.deniedBody, icon: AlertTriangle },
    unavailable: { title: c.unavailableTitle, body: c.unavailableBody, icon: AlertTriangle },
    closed: { title: c.closedTitle, body: c.closedBody, icon: Check },
    error: { title: "We could not open this request.", body: error || "Check the link and try again.", icon: AlertTriangle },
  }[state];
  const StateIcon = presentation.icon;

  return (
    <main className="track-shell">
      <section className="track-card" aria-labelledby="track-title">
        <header className="track-header">
          <Link className="track-brand" href="/" aria-label="Locate Now home">
            <span><LocateFixed size={22} /></span><strong>Locate Now</strong>
          </Link>
          <label className="track-language">
            <Languages size={16} aria-hidden="true" />
            <span className="sr-only">{c.language}</span>
            <select value={language} onChange={(event) => setLanguage(event.target.value as "en" | "es")}>
              <option value="en">English</option>
              <option value="es">Español</option>
            </select>
            <ChevronDown size={15} aria-hidden="true" />
          </label>
        </header>

        {assignment && (
          <div className="track-requester">
            <div className="track-request-label">
              <p className="eyebrow">
                {assignment.isTest
                  ? "SANDBOX LOCATION TEST"
                  : "LIVE LOCATION REQUEST"}
              </p>
              {assignment.isTest ? (
                <span className="track-test-pill">
                  <Radio size={13} aria-hidden="true" />
                  Test session
                </span>
              ) : null}
            </div>
            <h1 id="track-title">{c.intro} <span>{assignment.companyName}</span></h1>
            <div className="track-assignment">
              <div><small>ASSIGNED TO</small><strong>{assignment.driverName}</strong></div>
              {assignment.vehicleLabel && <div><small>VEHICLE / UNIT</small><strong>{assignment.vehicleLabel}</strong></div>}
              <div><small>{c.expires.toUpperCase()}</small><strong>{new Date(assignment.expiresAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</strong></div>
            </div>
          </div>
        )}

        <div className="privacy-disclosure">
          <ShieldCheck size={20} />
          <div><strong>{c.consent}</strong><p>{c.disclosure}</p></div>
        </div>

        <section className={`track-state state-${state}`} aria-live="polite" aria-busy={state === "loading" || state === "locating"}>
          <div className="track-state-icon">
            <StateIcon size={28} className={state === "loading" || state === "locating" ? "is-spinning" : ""} />
            {(state === "sharing" || state === "locating") && <i />}
          </div>
          <p className="track-state-kicker">
            {state === "sharing" ? `${sentCount} update${sentCount === 1 ? "" : "s"} delivered` : state}
          </p>
          <h2>{presentation.title}</h2>
          <p>{presentation.body}</p>

          {reading && (
            <div className="track-reading">
              <div><span><Crosshair size={16} />{c.accuracy}</span><strong>{formatAccuracy(reading.accuracy)}</strong></div>
              <div><span><Clock3 size={16} />{c.lastUpdate}</span><strong>{new Date(reading.capturedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" })}</strong></div>
              <div><span><Navigation size={16} />{c.speed}</span><strong>{reading.speed == null ? "—" : `${Math.round(reading.speed * 3.6)} km/h`}</strong></div>
            </div>
          )}

          {["ready", "denied", "unavailable", "error"].includes(state) && (
            <button className="track-primary" type="button" onClick={startSharing} disabled={!assignment}>
              {state === "ready" ? <Radio size={20} /> : <RefreshCw size={19} />}
              {state === "ready" ? c.start : c.retry}
            </button>
          )}
          {["sharing", "queued", "locating"].includes(state) && (
            <button className="track-stop" type="button" onClick={stopSharing}>
              <CircleStop size={19} /> {c.stop}
            </button>
          )}
          {reading && (
            <a
              className="track-map-link"
              href={`https://www.google.com/maps?q=${reading.latitude},${reading.longitude}`}
              target="_blank"
              rel="noreferrer"
            >
              {c.map} <ExternalLink size={16} />
            </a>
          )}
        </section>

        <div className="foreground-note">
          <BatteryMedium size={20} />
          <div><strong>{c.foreground}</strong><p>{c.foregroundBody}</p></div>
        </div>

        <footer className="track-footer">
          <span className={online ? "is-online" : "is-offline"}>{online ? <Signal size={16} /> : <SignalZero size={16} />}{online ? c.online : c.offline}</span>
          <span><ShieldCheck size={16} />{c.secure}</span>
        </footer>
      </section>
    </main>
  );
}
