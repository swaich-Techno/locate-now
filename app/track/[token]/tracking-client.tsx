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
import {
  type AdaptiveTrackingReading,
  shouldDeliverTrackingReading,
} from "@/lib/tracking-adaptive";
import { classifyTrackingDeliveryFailure } from "@/lib/tracking-delivery";
import {
  TRACKING_QUEUE_FLUSH_BATCH_SIZE,
  clearTrackingQueue as clearIndexedTrackingQueue,
  enqueueTrackingEvent,
  readTrackingQueue,
  removeTrackingEvents,
} from "@/lib/tracking-queue";

type ApiEnvelope<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code?: string; message: string } };

type Assignment = {
  publicId: string;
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
  clientEventId: string;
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

type SendOutcome = "DELIVERED" | "RETRY" | "DISCARD" | "TERMINAL";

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
    pausedTitle: "Sharing stopped on this device.",
    pausedBody:
      "You have stopped sending location from this device. The service request remains open until the sender closes it.",
    deniedTitle: "Location access is blocked.",
    deniedBody: "Allow Precise Location for this browser, then try again.",
    unavailableTitle: "Location is unavailable.",
    unavailableBody: "Move near a window or outdoors, then try again.",
    closedTitle: "This tracking request has ended.",
    closedBody: "No more location updates can be sent with this link.",
    start: "Start live sharing",
    retry: "Try again",
    stop: "Stop sharing from this device",
    restart: "Restart location sharing",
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
    pausedTitle: "Dejaste de compartir desde este dispositivo.",
    pausedBody:
      "Dejaste de enviar tu ubicación desde este dispositivo. La solicitud de servicio sigue abierta hasta que el remitente la cierre.",
    deniedTitle: "El acceso a la ubicación está bloqueado.",
    deniedBody: "Permite la ubicación precisa para este navegador e inténtalo de nuevo.",
    unavailableTitle: "La ubicación no está disponible.",
    unavailableBody: "Acércate a una ventana o sal al exterior e inténtalo de nuevo.",
    closedTitle: "Esta solicitud de seguimiento ha terminado.",
    closedBody: "Este enlace ya no puede enviar actualizaciones de ubicación.",
    start: "Comenzar a compartir",
    retry: "Intentar de nuevo",
    stop: "Dejar de compartir desde este dispositivo",
    restart: "Reiniciar ubicación compartida",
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
  const stateRef = useRef<TrackState>("loading");
  const latestReadingRef = useRef<Reading | null>(null);
  const lastScheduledReadingRef = useRef<AdaptiveTrackingReading | null>(null);
  const connectionRef = useRef(
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  const queueBusyRef = useRef(false);
  const stopRef = useRef(false);
  const requestStatusRef = useRef("");
  const queueScopeRef = useRef("");
  const c = copy[language];
  const sequenceKey = `locate-now-sequence-${token.slice(0, 12)}`;

  const changeState = useCallback((next: TrackState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const stopWatcher = useCallback(() => {
    if (watchRef.current !== null) {
      navigator.geolocation.clearWatch(watchRef.current);
      watchRef.current = null;
    }
  }, []);

  const clearQueue = useCallback(async () => {
    const scope = queueScopeRef.current;
    if (!scope) return;
    try {
      await clearIndexedTrackingQueue(scope);
    } catch {
      // The watcher is still stopped even when persistent browser storage is unavailable.
    }
  }, []);

  const saveQueue = useCallback(async (payload: Reading) => {
    const scope = queueScopeRef.current;
    if (!scope || stopRef.current || stateRef.current === "closed") return false;
    try {
      await enqueueTrackingEvent(scope, {
        ...payload,
        queuedOffline: true,
      });
      changeState("queued");
      return true;
    } catch {
      setError(
        "This browser could not save an offline update. Keep this page open and reconnect.",
      );
      return false;
    }
  }, [changeState]);

  const sendReading = useCallback(async (payload: Reading, fromQueue = false) => {
    if (stopRef.current) return "DISCARD" as const;
    try {
      const response = await fetch(`/api/track/${token}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...payload, queuedOffline: fromQueue || payload.queuedOffline }),
      });
      const result = (await response.json()) as ApiEnvelope<{
        delivered: boolean;
        duplicate?: boolean;
      }>;
      if (!result.ok) {
        const disposition = classifyTrackingDeliveryFailure(
          response.status,
          result.error.code,
        );
        setError(result.error.message);
        if (disposition === "TERMINAL") {
          stopRef.current = true;
          stopWatcher();
          await clearQueue();
          changeState("closed");
        } else if (disposition === "RETRY" && !fromQueue) {
          await saveQueue(payload);
        }
        return disposition;
      }
      setSentCount((count) => count + 1);
      if (!stopRef.current && stateRef.current !== "closed") {
        requestStatusRef.current = "ACTIVE";
        changeState("sharing");
      }
      return "DELIVERED";
    } catch (sendError) {
      if (stopRef.current) return "DISCARD";
      if (!fromQueue) {
        await saveQueue(payload);
      }
      setError(sendError instanceof Error ? sendError.message : "Could not deliver this update.");
      return "RETRY";
    }
  }, [changeState, clearQueue, saveQueue, stopWatcher, token]);

  const flushQueue = useCallback(async () => {
    if (queueBusyRef.current) return;
    if (stopRef.current || stateRef.current === "closed") {
      await clearQueue();
      return;
    }
    if (!navigator.onLine) return;
    const scope = queueScopeRef.current;
    if (!scope) return;
    queueBusyRef.current = true;
    try {
      while (navigator.onLine && !stopRef.current) {
        const queued = await readTrackingQueue<Reading>(scope);
        const batch = queued.slice(0, TRACKING_QUEUE_FLUSH_BATCH_SIZE);
        if (!batch.length) break;
        const removeIds: string[] = [];
        let retryLater = false;
        for (const event of batch) {
          if (stopRef.current) break;
          const outcome: SendOutcome = await sendReading(
            { ...event.payload, queuedOffline: true },
            true,
          );
          if (outcome === "DELIVERED" || outcome === "DISCARD") {
            removeIds.push(event.clientEventId);
          } else if (outcome === "TERMINAL") {
            await clearQueue();
            retryLater = true;
            break;
          } else {
            retryLater = true;
            break;
          }
        }
        await removeTrackingEvents(scope, removeIds);
        if (retryLater || batch.length < TRACKING_QUEUE_FLUSH_BATCH_SIZE) break;
      }
    } catch (queueError) {
      setError(
        queueError instanceof Error
          ? queueError.message
          : "Queued updates could not be synchronized.",
      );
    } finally {
      queueBusyRef.current = false;
    }
  }, [clearQueue, sendReading]);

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
        const nextAssignment = payload.data.request;
        setAssignment(nextAssignment);
        queueScopeRef.current = nextAssignment.publicId;
        requestStatusRef.current = nextAssignment.status;
        if (nextAssignment.status === "RECIPIENT_STOPPED") {
          stopRef.current = true;
          changeState("paused");
        } else {
          stopRef.current = false;
          changeState("ready");
        }
      })
      .catch((loadError) => {
        setError(loadError instanceof Error ? loadError.message : "This link could not be opened.");
        if (stateRef.current !== "closed") changeState("error");
      });

    const handleOnline = () => {
      connectionRef.current = true;
      setOnline(true);
      if (
        !stopRef.current &&
        stateRef.current !== "closed" &&
        watchRef.current !== null
      ) {
        void flushQueue();
      }
    };
    const handleOffline = () => {
      connectionRef.current = false;
      setOnline(false);
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      stopRef.current = true;
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      stopWatcher();
    };
  }, [changeState, flushQueue, sequenceKey, stopWatcher, token]);

  async function sendRecipientAction(
    action: "START_SHARING" | "STOP_SHARING",
  ) {
    try {
      const response = await fetch(`/api/track/${token}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action,
          deviceId: deviceRef.current,
          clientEventId: crypto.randomUUID(),
        }),
        keepalive: action === "STOP_SHARING",
      });
      const result = (await response.json()) as ApiEnvelope<{
        status: string;
        requestRemainsOpen: boolean;
      }>;
      if (!result.ok) {
        setError(result.error.message);
        const disposition = classifyTrackingDeliveryFailure(
          response.status,
          result.error.code,
        );
        if (disposition === "TERMINAL") {
          stopRef.current = true;
          stopWatcher();
          await clearQueue();
          changeState("closed");
          return false;
        }
        return disposition === "RETRY";
      }
      requestStatusRef.current = result.data.status;
      return true;
    } catch (actionError) {
      setError(
        actionError instanceof Error
          ? actionError.message
          : "Could not synchronize the sharing status.",
      );
      return action === "START_SHARING";
    }
  }

  async function startSharing() {
    if (!("geolocation" in navigator)) {
      changeState("unavailable");
      return;
    }
    stopWatcher();
    stopRef.current = false;
    lastScheduledReadingRef.current = null;
    changeState("locating");
    setError("");
    if (!(await sendRecipientAction("START_SHARING"))) return;
    if (navigator.onLine) void flushQueue();

    watchRef.current = navigator.geolocation.watchPosition(
      (position) => {
        if (stopRef.current) return;
        const adaptiveReading: AdaptiveTrackingReading = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
          speed: position.coords.speed,
          capturedAt: position.timestamp,
        };
        if (
          !shouldDeliverTrackingReading({
            current: adaptiveReading,
            lastDelivered: lastScheduledReadingRef.current,
          })
        ) {
          return;
        }
        lastScheduledReadingRef.current = adaptiveReading;
        const now = Date.now();
        sequenceRef.current = Math.max(sequenceRef.current + 1, now);
        try {
          localStorage.setItem(sequenceKey, String(sequenceRef.current));
        } catch {
          // The timestamp floor still avoids resetting to a low sequence in this session.
        }
        const payload: Reading = {
          deviceId: deviceRef.current,
          clientEventId: crypto.randomUUID(),
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
          altitude: position.coords.altitude,
          heading: position.coords.heading,
          speed: position.coords.speed,
          capturedAt: position.timestamp,
          queuedOffline: !connectionRef.current,
          sequence: sequenceRef.current,
        };
        latestReadingRef.current = payload;
        setReading(payload);
        if (connectionRef.current) void sendReading(payload);
        else {
          void saveQueue(payload);
        }
      },
      (geoError) => {
        stopWatcher();
        changeState(geoError.code === geoError.PERMISSION_DENIED ? "denied" : "unavailable");
        setError(geoError.message);
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
    );
  }

  async function stopSharing() {
    stopRef.current = true;
    requestStatusRef.current = "RECIPIENT_STOPPED";
    stopWatcher();
    await clearQueue();
    changeState("paused");
    await sendRecipientAction("STOP_SHARING");
  }

  const presentation = {
    loading: { title: "Opening secure request…", body: "Verifying this tracking link.", icon: LoaderCircle },
    ready: { title: c.readyTitle, body: c.readyBody, icon: ShieldCheck },
    locating: { title: c.locatingTitle, body: c.locatingBody, icon: Crosshair },
    sharing: { title: c.sharingTitle, body: c.sharingBody, icon: Radio },
    queued: { title: c.queuedTitle, body: c.queuedBody, icon: SignalZero },
    paused: { title: c.pausedTitle, body: c.pausedBody, icon: MapPin },
    denied: { title: c.deniedTitle, body: c.deniedBody, icon: AlertTriangle },
    unavailable: { title: c.unavailableTitle, body: c.unavailableBody, icon: AlertTriangle },
    closed: { title: c.closedTitle, body: error || c.closedBody, icon: Check },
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

          {["ready", "paused", "denied", "unavailable", "error"].includes(state) && (
            <button className="track-primary" type="button" onClick={() => void startSharing()} disabled={!assignment}>
              {state === "ready" ? <Radio size={20} /> : <RefreshCw size={19} />}
              {state === "paused" ? c.restart : state === "ready" ? c.start : c.retry}
            </button>
          )}
          {["sharing", "queued", "locating"].includes(state) && (
            <button className="track-stop" type="button" onClick={() => void stopSharing()}>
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
