"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import {
  ArrowLeft,
  Check,
  Clock3,
  Copy,
  Crosshair,
  Link2,
  LoaderCircle,
  LockKeyhole,
  MapPin,
  Radio,
  ShieldCheck,
  Signal,
  SignalZero,
  Smartphone,
} from "lucide-react";

type DemoState =
  | "PENDING"
  | "LOCATING"
  | "LIVE"
  | "DENIED"
  | "ERROR"
  | "EXPIRED";

type DemoReading = {
  latitude: number;
  longitude: number;
  accuracy: number;
  capturedAt: number;
};

function subscribeToConnection(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

function getConnectionSnapshot() {
  return navigator.onLine;
}

export function DemoClient({ demoUrl }: { demoUrl: string }) {
  const expiredRef = useRef(false);
  const [copied, setCopied] = useState(false);
  const online = useSyncExternalStore(
    subscribeToConnection,
    getConnectionSnapshot,
    () => true,
  );
  const [state, setState] = useState<DemoState>("PENDING");
  const [reading, setReading] = useState<DemoReading | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      expiredRef.current = true;
      setReading(null);
      setState("EXPIRED");
    }, 15 * 60 * 1_000);
    return () => window.clearTimeout(timer);
  }, []);

  async function copyDemoLink() {
    if (!demoUrl) return;
    try {
      await navigator.clipboard.writeText(demoUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2_000);
    } catch {
      setCopied(false);
    }
  }

  function requestLocation() {
    if (expiredRef.current) return;
    if (!("geolocation" in navigator)) {
      setState("ERROR");
      return;
    }
    setState("LOCATING");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (expiredRef.current) return;
        setReading({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
          capturedAt: position.timestamp,
        });
        setState("LIVE");
      },
      (error) => {
        if (expiredRef.current) return;
        setState(error.code === error.PERMISSION_DENIED ? "DENIED" : "ERROR");
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
    );
  }

  const stateCopy = {
    PENDING: {
      title: "Share your location with the demo?",
      body: "Your browser will ask for permission only after you press the button. The reading stays on this device and is never sent to Locate Now.",
    },
    LOCATING: {
      title: "Waiting for your browser",
      body: "Approve precise location if you want to see the complete driver experience.",
    },
    LIVE: {
      title: "Location shared",
      body: "This is what a driver sees after a successful, consented reading. In this demo, the coordinates remain only in this browser tab.",
    },
    DENIED: {
      title: "Location permission denied",
      body: "Nothing was collected. You can change this site’s location permission in your browser settings and try again.",
    },
    ERROR: {
      title: "Location is unavailable",
      body: "The browser could not provide a location. No coordinates were stored or transmitted.",
    },
    EXPIRED: {
      title: "Demo session expired",
      body: "The temporary reading was cleared after 15 minutes. Reload the page to start a new device-only demo.",
    },
  }[state];

  return (
    <main className="demo-shell">
      <header className="demo-topbar">
        <Link href="/" className="demo-back-link">
          <ArrowLeft aria-hidden="true" size={17} />
          Back to Locate Now
        </Link>
        <span>
          <ShieldCheck aria-hidden="true" size={16} />
          Safe, device-only demo
        </span>
      </header>

      <section className="demo-intro">
        <p className="eyebrow">TRY IT ON YOUR OWN PHONE</p>
        <h1>See the full permission flow without entering customer data.</h1>
        <p>
          Scan the code or copy this test link. Every visitor gets the same
          isolated demo page, and any location reading stays on that visitor’s
          device.
        </p>
      </section>

      <section className="demo-grid" aria-label="Locate Now demonstration">
        <article className="demo-dispatch-card">
          <div className="demo-card-heading">
            <span><Link2 aria-hidden="true" size={21} /></span>
            <div>
              <p className="eyebrow">DISPATCH PREVIEW</p>
              <h2>Send this test link</h2>
            </div>
          </div>
          <div className="demo-qr">
            <QRCodeSVG
              aria-label="QR code for this safe demo"
              bgColor="#ffffff"
              fgColor="#0f766e"
              level="M"
              marginSize={2}
              size={196}
              value={demoUrl}
            />
          </div>
          <button className="ln-button ln-button-secondary full" onClick={() => void copyDemoLink()} type="button">
            {copied ? <Check aria-hidden="true" size={18} /> : <Copy aria-hidden="true" size={18} />}
            {copied ? "Test link copied" : "Copy test link"}
          </button>
          <p className="demo-safety-note">
            <LockKeyhole aria-hidden="true" size={16} />
            No account, database record, tracking token, or shared location is created.
          </p>
        </article>

        <article className="demo-driver-card" aria-live="polite">
          <div className="demo-requester">
            <span><Smartphone aria-hidden="true" size={21} /></span>
            <div>
              <small>REQUESTING COMPANY</small>
              <strong>Locate Now Demo</strong>
            </div>
            <ShieldCheck aria-label="Demo requester" size={19} />
          </div>

          <dl className="demo-context">
            <div><dt>UNIT / REFERENCE</dt><dd>DEMO-125</dd></div>
            <div><dt>REASON</dt><dd>Show how roadside dispatch receives an exact location.</dd></div>
            <div><dt>SESSION EXPIRATION</dt><dd>15 minutes after opening</dd></div>
          </dl>

          <div className={`demo-state state-${state.toLowerCase()}`}>
            <span className="demo-state-icon">
              {state === "LOCATING" ? (
                <LoaderCircle aria-hidden="true" className="is-spinning" size={28} />
              ) : state === "LIVE" ? (
                <Radio aria-hidden="true" size={28} />
              ) : (
                <MapPin aria-hidden="true" size={28} />
              )}
            </span>
            <p className="eyebrow">{state}</p>
            <h2>{stateCopy.title}</h2>
            <p>{stateCopy.body}</p>

            {reading ? (
              <dl className="demo-reading">
                <div><dt>LATITUDE</dt><dd>{reading.latitude.toFixed(6)}</dd></div>
                <div><dt>LONGITUDE</dt><dd>{reading.longitude.toFixed(6)}</dd></div>
                <div><dt>GPS ACCURACY</dt><dd>±{Math.round(reading.accuracy)} m</dd></div>
                <div><dt>LAST UPDATED</dt><dd>{new Date(reading.capturedAt).toLocaleTimeString()}</dd></div>
              </dl>
            ) : null}

            {state !== "LOCATING" && state !== "EXPIRED" ? (
              <button className="track-primary" onClick={requestLocation} type="button">
                <Crosshair aria-hidden="true" size={20} />
                {state === "PENDING" ? "Share My Location" : "Try again"}
              </button>
            ) : null}
          </div>

          <footer className="demo-driver-footer">
            <span className={online ? "is-online" : "is-offline"}>
              {online ? <Signal size={16} /> : <SignalZero size={16} />}
              {online ? "Connected" : "Offline"}
            </span>
            <span><Clock3 size={16} /> Temporary session</span>
          </footer>
        </article>
      </section>
    </main>
  );
}
