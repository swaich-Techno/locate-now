"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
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
  TRACKING_LANGUAGE_OPTIONS,
  detectTrackingLanguage,
  isTrackingLanguage,
  trackingApiErrorKey,
  trackingCopy,
  trackingLocale,
  type TrackingErrorKey,
  type TrackingLanguage,
} from "@/lib/tracking-localization";
import {
  TRACKING_QUEUE_FLUSH_BATCH_SIZE,
  clearStaleTrackingQueues,
  clearTrackingQueue as clearIndexedTrackingQueue,
  enqueueTrackingEvent,
  readTrackingQueue,
  removeTrackingEvents,
  trackingQueueScope,
} from "@/lib/tracking-queue";

type ApiEnvelope<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code?: string; message: string } };

type Assignment = {
  publicId: string;
  tokenVersion: number;
  title: string;
  driverName: string;
  vehicleLabel: string;
  jobNumber: string;
  reasonForLocation: string;
  requesterName: string;
  requesterDepartment: string;
  supportPhone: string;
  companyName: string;
  legalBusinessName: string;
  senderVerified: boolean;
  requestedSharingMinutes: number;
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
  | "permission"
  | "locating"
  | "sharing"
  | "queued"
  | "sharedOnce"
  | "paused"
  | "denied"
  | "unavailable"
  | "expired"
  | "replaced"
  | "closed"
  | "error";

type SendOutcome = "DELIVERED" | "RETRY" | "DISCARD" | "TERMINAL";

type SharingMode = "continuous" | "once";

const DEVICE_KEY = "locate-now-device-id";
const subscribeToBrowserLanguage = () => () => undefined;

function logTrackingClientEvent(event: string, code: string) {
  console.warn(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      service: "locate-now-recipient",
      level: "warn",
      event,
      code,
    }),
  );
}

function browserLanguageSnapshot(): TrackingLanguage {
  return detectTrackingLanguage(
    navigator.languages?.length ? navigator.languages : [navigator.language],
  );
}

function serverLanguageSnapshot(): TrackingLanguage {
  return "en";
}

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

function formatAccuracy(value: number | undefined, language: TrackingLanguage) {
  if (value === undefined) return "—";
  const locale = trackingLocale(language);
  return value < 1000
    ? `±${new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value)} m`
    : `±${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value / 1000)} km`;
}

function formatRequestedDuration(
  minutes: number,
  language: TrackingLanguage,
) {
  const copy = trackingCopy[language];
  const safeMinutes = Math.max(1, Math.round(minutes));
  const hours = Math.floor(safeMinutes / 60);
  const remainingMinutes = safeMinutes % 60;
  if (hours === 0) return copy.durationMinutes(remainingMinutes);
  if (remainingMinutes === 0) return copy.durationHours(hours);
  return `${copy.durationHours(hours)} ${copy.durationMinutes(remainingMinutes)}`;
}

function supportPhoneHref(value: string) {
  return `tel:${value.replace(/[^\d+]/g, "")}`;
}

export function TrackingClient({ token }: { token: string }) {
  const browserLanguage = useSyncExternalStore(
    subscribeToBrowserLanguage,
    browserLanguageSnapshot,
    serverLanguageSnapshot,
  );
  const [selectedLanguage, setSelectedLanguage] =
    useState<TrackingLanguage | null>(null);
  const language = selectedLanguage ?? browserLanguage;
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [state, setState] = useState<TrackState>("loading");
  const [errorKey, setErrorKey] = useState<TrackingErrorKey | null>(null);
  const [pendingMode, setPendingMode] =
    useState<SharingMode>("continuous");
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
  const queueEpochRef = useRef(0);
  const pendingQueueWritesRef = useRef<Set<Promise<void>>>(new Set());
  const permissionSyncedRef = useRef(false);
  const c = trackingCopy[language];
  const error = errorKey ? c[errorKey] : "";
  const sequenceKey = `locate-now-sequence-${token.slice(0, 12)}`;

  const terminalStateForCode = useCallback((code?: string): TrackState => {
    if (code === "LINK_EXPIRED") return "expired";
    if (code === "LINK_REPLACED") return "replaced";
    return "closed";
  }, []);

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

  const invalidateAndClearQueue = useCallback(async () => {
    queueEpochRef.current += 1;
    const pendingWrites = [...pendingQueueWritesRef.current];
    if (pendingWrites.length) {
      await Promise.allSettled(pendingWrites);
    }
    await clearQueue();
  }, [clearQueue]);

  const saveQueue = useCallback(async (payload: Reading) => {
    const scope = queueScopeRef.current;
    const epoch = queueEpochRef.current;
    if (
      !scope ||
      stopRef.current ||
      ["closed", "expired", "replaced"].includes(stateRef.current)
    ) {
      return false;
    }
    const write = enqueueTrackingEvent(scope, {
      ...payload,
      queuedOffline: true,
    }).then(async () => {
      if (
        epoch !== queueEpochRef.current ||
        scope !== queueScopeRef.current ||
        stopRef.current ||
        ["closed", "expired", "replaced"].includes(stateRef.current)
      ) {
        await clearIndexedTrackingQueue(scope);
      }
    });
    pendingQueueWritesRef.current.add(write);
    try {
      await write;
      if (
        epoch !== queueEpochRef.current ||
        scope !== queueScopeRef.current ||
        stopRef.current ||
        ["closed", "expired", "replaced"].includes(stateRef.current)
      ) {
        return false;
      }
      changeState("queued");
      return true;
    } catch {
      if (
        epoch === queueEpochRef.current &&
        scope === queueScopeRef.current &&
        !stopRef.current
      ) {
        setErrorKey("offlineSaveError");
      }
      return false;
    } finally {
      pendingQueueWritesRef.current.delete(write);
    }
  }, [changeState]);

  const sendReading = useCallback(
    async (
      payload: Reading,
      fromQueue = false,
      queueOnRetry = true,
    ): Promise<SendOutcome> => {
      if (stopRef.current) return "DISCARD";
      try {
        const response = await fetch(`/api/track/${token}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            ...payload,
            queuedOffline: fromQueue || payload.queuedOffline,
          }),
        });
        const result = (await response.json()) as ApiEnvelope<{
          delivered: boolean;
          duplicate?: boolean;
        }>;
        if (!result.ok) {
          logTrackingClientEvent(
            "location_update_failure",
            result.error.code ?? `HTTP_${response.status}`,
          );
          const disposition = classifyTrackingDeliveryFailure(
            response.status,
            result.error.code,
          );
          setErrorKey(
            trackingApiErrorKey(result.error.code, "deliveryError"),
          );
          if (disposition === "TERMINAL") {
            stopRef.current = true;
            stopWatcher();
            await invalidateAndClearQueue();
            changeState(terminalStateForCode(result.error.code));
          } else if (
            disposition === "RETRY" &&
            !fromQueue &&
            queueOnRetry
          ) {
            await saveQueue(payload);
          }
          return disposition;
        }
        setErrorKey(null);
        setSentCount((count) => count + 1);
        if (
          !stopRef.current &&
          !["closed", "expired", "replaced"].includes(stateRef.current)
        ) {
          requestStatusRef.current = "ACTIVE";
          changeState("sharing");
        }
        return "DELIVERED";
      } catch {
        logTrackingClientEvent("location_update_failure", "NETWORK_ERROR");
        if (stopRef.current) return "DISCARD";
        if (!fromQueue && queueOnRetry) {
          await saveQueue(payload);
        }
        setErrorKey("deliveryError");
        return "RETRY";
      }
    },
    [
      changeState,
      invalidateAndClearQueue,
      saveQueue,
      stopWatcher,
      terminalStateForCode,
      token,
    ],
  );

  const flushQueue = useCallback(async () => {
    if (queueBusyRef.current) return;
    if (
      stopRef.current ||
      ["closed", "expired", "replaced"].includes(stateRef.current)
    ) {
      await invalidateAndClearQueue();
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
            await invalidateAndClearQueue();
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
    } catch {
      setErrorKey("queueSyncError");
    } finally {
      queueBusyRef.current = false;
    }
  }, [invalidateAndClearQueue, sendReading]);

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
          setErrorKey(
            trackingApiErrorKey(payload.error.code, "linkOpenError"),
          );
          changeState(
            [404, 410].includes(response.status)
              ? terminalStateForCode(payload.error.code)
              : "error",
          );
          return;
        }
        const nextAssignment = payload.data.request;
        setErrorKey(null);
        setAssignment(nextAssignment);
        const nextScope = trackingQueueScope(
          nextAssignment.publicId,
          nextAssignment.tokenVersion,
        );
        queueEpochRef.current += 1;
        const pendingWrites = [...pendingQueueWritesRef.current];
        if (pendingWrites.length) {
          await Promise.allSettled(pendingWrites);
        }
        await clearStaleTrackingQueues(
          nextAssignment.publicId,
          nextScope,
        );
        queueScopeRef.current = nextScope;
        requestStatusRef.current = nextAssignment.status;
        if (nextAssignment.status === "RECIPIENT_STOPPED") {
          stopRef.current = true;
          await clearIndexedTrackingQueue(nextScope);
          changeState("paused");
        } else if (nextAssignment.status === "PERMISSION_DENIED") {
          stopRef.current = true;
          await clearIndexedTrackingQueue(nextScope);
          changeState("denied");
        } else {
          stopRef.current = false;
          changeState("ready");
        }
      })
      .catch(() => {
        setErrorKey("linkOpenError");
        if (
          !["closed", "expired", "replaced"].includes(stateRef.current)
        ) {
          changeState("error");
        }
      });

    const handleOnline = () => {
      connectionRef.current = true;
      setOnline(true);
      if (
        !stopRef.current &&
        !["closed", "expired", "replaced"].includes(stateRef.current) &&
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
      queueEpochRef.current += 1;
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      stopWatcher();
    };
  }, [
    changeState,
    flushQueue,
    sequenceKey,
    stopWatcher,
    terminalStateForCode,
    token,
  ]);

  async function sendRecipientAction(
    action:
      | "START_SHARING"
      | "GRANT_PERMISSION"
      | "DENY_PERMISSION"
      | "STOP_SHARING",
    completionMode?: "ONE_TIME",
  ) {
    try {
      const response = await fetch(`/api/track/${token}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action,
          deviceId: deviceRef.current,
          clientEventId: crypto.randomUUID(),
          ...(completionMode ? { completionMode } : {}),
        }),
        keepalive: action === "STOP_SHARING",
      });
      const result = (await response.json()) as ApiEnvelope<{
        status: string;
        requestRemainsOpen: boolean;
      }>;
      if (!result.ok) {
        setErrorKey(
          trackingApiErrorKey(result.error.code, "actionSyncError"),
        );
        const disposition = classifyTrackingDeliveryFailure(
          response.status,
          result.error.code,
        );
        if (disposition === "TERMINAL") {
          stopRef.current = true;
          stopWatcher();
          await invalidateAndClearQueue();
          changeState(terminalStateForCode(result.error.code));
          return false;
        }
        return action === "START_SHARING" && disposition === "RETRY";
      }
      setErrorKey(null);
      requestStatusRef.current = result.data.status;
      return true;
    } catch {
      setErrorKey("actionSyncError");
      return action === "START_SHARING";
    }
  }

  function prepareSharing(mode: SharingMode) {
    if (!("geolocation" in navigator)) {
      changeState("unavailable");
      return;
    }
    setPendingMode(mode);
    setErrorKey(null);
    changeState("permission");
  }

  function cancelPreparedSharing() {
    setErrorKey(null);
    changeState(
      requestStatusRef.current === "RECIPIENT_STOPPED" ? "paused" : "ready",
    );
  }

  function readingFromPosition(position: GeolocationPosition): Reading {
    const now = Date.now();
    sequenceRef.current = Math.max(sequenceRef.current + 1, now);
    try {
      localStorage.setItem(sequenceKey, String(sequenceRef.current));
    } catch {
      // The timestamp floor still avoids resetting to a low sequence in this session.
    }
    return {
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
  }

  async function handleGeolocationError(geoError: GeolocationPositionError) {
    logTrackingClientEvent(
      geoError.code === geoError.PERMISSION_DENIED
        ? "permission_denied"
        : "gps_unavailable",
      `GEOLOCATION_${geoError.code}`,
    );
    stopRef.current = true;
    stopWatcher();
    if (geoError.code === geoError.PERMISSION_DENIED) {
      await invalidateAndClearQueue();
      await sendRecipientAction("DENY_PERMISSION");
      requestStatusRef.current = "PERMISSION_DENIED";
    }
    if (
      ["closed", "expired", "replaced"].includes(stateRef.current)
    ) {
      return;
    }
    setErrorKey(null);
    changeState(
      geoError.code === geoError.PERMISSION_DENIED
        ? "denied"
        : "unavailable",
    );
  }

  async function deliverOneTimePosition(position: GeolocationPosition) {
    if (stopRef.current) return;
    permissionSyncedRef.current = true;
    await sendRecipientAction("GRANT_PERMISSION");
    const payload = readingFromPosition(position);
    latestReadingRef.current = payload;
    setReading(payload);
    const outcome = await sendReading(payload, false, false);

    if (
      ["closed", "expired", "replaced"].includes(stateRef.current)
    ) {
      return;
    }

    stopRef.current = true;
    requestStatusRef.current = "RECIPIENT_STOPPED";
    stopWatcher();
    await invalidateAndClearQueue();
    const stopSynced = await sendRecipientAction(
      "STOP_SHARING",
      "ONE_TIME",
    );
    if (
      ["closed", "expired", "replaced"].includes(stateRef.current)
    ) {
      return;
    }

    if (outcome === "DELIVERED") {
      setErrorKey(stopSynced ? null : "actionSyncError");
      changeState("sharedOnce");
      return;
    }
    setErrorKey("deliveryError");
    changeState("error");
  }

  async function startSharing() {
    if (!("geolocation" in navigator)) {
      changeState("unavailable");
      return;
    }
    if (pendingMode === "once" && !navigator.onLine) {
      setErrorKey("singleNeedsConnection");
      changeState("error");
      return;
    }
    stopWatcher();
    stopRef.current = false;
    permissionSyncedRef.current = false;
    lastScheduledReadingRef.current = null;
    changeState("locating");
    setErrorKey(null);
    if (!(await sendRecipientAction("START_SHARING"))) {
      if (
        !["closed", "expired", "replaced"].includes(stateRef.current)
      ) {
        changeState("error");
      }
      return;
    }
    if (navigator.onLine && pendingMode === "continuous") void flushQueue();

    if (pendingMode === "once") {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          void deliverOneTimePosition(position);
        },
        (geoError) => {
          void handleGeolocationError(geoError);
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
      );
      return;
    }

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
        const deliver = async () => {
          if (!permissionSyncedRef.current) {
            permissionSyncedRef.current = true;
            await sendRecipientAction("GRANT_PERMISSION");
          }
          const payload = readingFromPosition(position);
          latestReadingRef.current = payload;
          setReading(payload);
          if (connectionRef.current) await sendReading(payload);
          else await saveQueue(payload);
        };
        void deliver();
      },
      (geoError) => {
        void handleGeolocationError(geoError);
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
    );
  }

  async function stopSharing() {
    stopRef.current = true;
    requestStatusRef.current = "RECIPIENT_STOPPED";
    stopWatcher();
    await invalidateAndClearQueue();
    changeState("paused");
    const stopSynced = await sendRecipientAction("STOP_SHARING");
    if (stopSynced) setErrorKey(null);
  }

  const presentation = {
    loading: {
      title: c.loadingTitle,
      body: c.loadingBody,
      kicker: c.loadingKicker,
      icon: LoaderCircle,
    },
    ready: {
      title: c.readyTitle,
      body: c.readyBody,
      kicker: c.readyKicker,
      icon: ShieldCheck,
    },
    permission: {
      title: c.permissionTitle,
      body: `${
        pendingMode === "once"
          ? c.permissionOnceBody
          : c.permissionContinuousBody
      } ${c.permissionInstruction}`,
      kicker: c.permissionKicker,
      icon: ShieldCheck,
    },
    locating: {
      title: c.locatingTitle,
      body: c.locatingBody,
      kicker: c.locatingKicker,
      icon: Crosshair,
    },
    sharing: {
      title: c.sharingTitle,
      body: c.sharingBody,
      kicker: c.updatesDelivered(sentCount),
      icon: Radio,
    },
    queued: {
      title: c.queuedTitle,
      body: c.queuedBody,
      kicker: c.queuedKicker,
      icon: SignalZero,
    },
    sharedOnce: {
      title: c.sharedOnceTitle,
      body: error ? `${c.sharedOnceBody} ${error}` : c.sharedOnceBody,
      kicker: c.sharedOnceKicker,
      icon: Check,
    },
    paused: {
      title: c.pausedTitle,
      body: error ? `${c.pausedBody} ${error}` : c.pausedBody,
      kicker: c.pausedKicker,
      icon: MapPin,
    },
    denied: {
      title: c.deniedTitle,
      body: c.deniedBody,
      kicker: c.deniedKicker,
      icon: AlertTriangle,
    },
    unavailable: {
      title: c.unavailableTitle,
      body: c.unavailableBody,
      kicker: c.unavailableKicker,
      icon: AlertTriangle,
    },
    expired: {
      title: c.expiredTitle,
      body: c.expiredBody,
      kicker: c.expiredKicker,
      icon: Clock3,
    },
    replaced: {
      title: c.replacedTitle,
      body: c.replacedBody,
      kicker: c.replacedKicker,
      icon: RefreshCw,
    },
    closed: {
      title: c.closedTitle,
      body: error || c.closedBody,
      kicker: c.closedKicker,
      icon: Check,
    },
    error: {
      title: c.errorTitle,
      body: error || c.errorBody,
      kicker: c.errorKicker,
      icon: AlertTriangle,
    },
  }[state];
  const StateIcon = presentation.icon;
  const canChooseSharing =
    assignment !== null &&
    ["ready", "paused", "sharedOnce", "denied", "unavailable", "error"].includes(
      state,
    );
  const continuousLabel =
    state === "paused" || state === "sharedOnce"
      ? c.restart
      : state === "ready"
        ? c.start
        : c.retry;

  return (
    <main className="track-shell" lang={language}>
      <section
        className="track-card"
        aria-labelledby={assignment ? "track-title" : "track-state-title"}
      >
        <header className="track-header">
          <Link className="track-brand" href="/" aria-label={c.homeAria}>
            <span><LocateFixed size={22} /></span><strong>Locate Now</strong>
          </Link>
          <label className="track-language">
            <Languages size={16} aria-hidden="true" />
            <span className="sr-only">{c.language}</span>
            <select
              value={language}
              aria-label={c.language}
              onChange={(event) => {
                if (isTrackingLanguage(event.target.value)) {
                  setSelectedLanguage(event.target.value);
                }
              }}
            >
              {TRACKING_LANGUAGE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <ChevronDown size={15} aria-hidden="true" />
          </label>
        </header>

        {assignment && (
          <div className="track-requester">
            <div className="track-request-label">
              <p className="eyebrow">
                {assignment.isTest
                  ? c.sandboxLocationTest
                  : c.liveLocationRequest}
                {" · "}
                {assignment.title}
              </p>
              <span className="track-test-pill">
                {assignment.isTest ? (
                  <Radio size={13} aria-hidden="true" />
                ) : (
                  <ShieldCheck size={13} aria-hidden="true" />
                )}
                {assignment.isTest ? c.testSession : c.verifiedBusiness}
              </span>
            </div>
            <h1 id="track-title">{c.intro} <span>{assignment.companyName}</span></h1>
            {assignment.senderVerified && (
              <p className="track-legal-name">
                <ShieldCheck size={15} aria-hidden="true" />
                <span>{c.verifiedLegalName}: <strong>{assignment.legalBusinessName}</strong></span>
              </p>
            )}
            <div className="track-assignment">
              <div><small>{c.assignedTo}</small><strong>{assignment.driverName}</strong></div>
              {assignment.vehicleLabel && <div><small>{c.vehicleUnit}</small><strong>{assignment.vehicleLabel}</strong></div>}
              {assignment.jobNumber && <div><small>{c.jobWorkOrder}</small><strong>{assignment.jobNumber}</strong></div>}
              <div>
                <small>{c.requestedDuration}</small>
                <strong>
                  {formatRequestedDuration(
                    assignment.requestedSharingMinutes,
                    language,
                  )}
                </strong>
              </div>
              <div>
                <small>{c.expires}</small>
                <strong>
                  {new Date(assignment.expiresAt).toLocaleString(
                    trackingLocale(language),
                    {
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    },
                  )}
                </strong>
              </div>
            </div>
            <div className="track-request-reason">
              <small>{c.reasonForLocation}</small>
              <strong>{assignment.reasonForLocation}</strong>
            </div>
            {(assignment.requesterName ||
              assignment.requesterDepartment ||
              assignment.supportPhone) && (
              <div className="track-sender-contact">
                {(assignment.requesterName ||
                  assignment.requesterDepartment) && (
                  <div>
                    <small>{c.requestedBy}</small>
                    <strong>
                      {[assignment.requesterName, assignment.requesterDepartment]
                        .filter(Boolean)
                        .join(" · ")}
                    </strong>
                  </div>
                )}
                {assignment.supportPhone && (
                  <div>
                    <small>{c.supportPhone}</small>
                    <a href={supportPhoneHref(assignment.supportPhone)}>
                      {assignment.supportPhone}
                    </a>
                  </div>
                )}
              </div>
            )}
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
            {presentation.kicker}
          </p>
          <h2 id="track-state-title">{presentation.title}</h2>
          <p>{presentation.body}</p>

          {reading && (
            <div className="track-reading">
              <div><span><Crosshair size={16} />{c.accuracy}</span><strong>{formatAccuracy(reading.accuracy, language)}</strong></div>
              <div>
                <span><Clock3 size={16} />{c.lastUpdate}</span>
                <strong>
                  {new Date(reading.capturedAt).toLocaleTimeString(
                    trackingLocale(language),
                    {
                      hour: "numeric",
                      minute: "2-digit",
                      second: "2-digit",
                    },
                  )}
                </strong>
              </div>
              <div>
                <span><Navigation size={16} />{c.speed}</span>
                <strong>
                  {reading.speed == null
                    ? "—"
                    : `${new Intl.NumberFormat(trackingLocale(language), {
                        maximumFractionDigits: 0,
                      }).format(reading.speed * 3.6)} km/h`}
                </strong>
              </div>
            </div>
          )}

          {canChooseSharing && (
            <>
              <button
                className="track-primary"
                type="button"
                onClick={() => prepareSharing("continuous")}
              >
                {state === "ready" ? <Radio size={20} /> : <RefreshCw size={19} />}
                {continuousLabel}
              </button>
              <button
                className="track-map-link"
                type="button"
                onClick={() => prepareSharing("once")}
              >
                <MapPin size={17} />
                {state === "sharedOnce" ? c.shareOnceAgain : c.shareOnce}
              </button>
            </>
          )}
          {state === "permission" && (
            <>
              <button
                className="track-primary"
                type="button"
                onClick={() => void startSharing()}
              >
                <Crosshair size={20} />
                {pendingMode === "once" ? c.allowOnce : c.allowContinuous}
              </button>
              <button
                className="track-map-link"
                type="button"
                onClick={cancelPreparedSharing}
              >
                {c.cancel}
              </button>
            </>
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
