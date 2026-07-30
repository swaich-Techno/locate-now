"use client";

import { useRef, useState } from "react";
import { Download, Share2 } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";

type TrackingShareCardProps = {
  onShared?: () => void;
  url: string;
};

export function TrackingShareCard({
  onShared,
  url,
}: TrackingShareCardProps) {
  const qrContainer = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState("");

  async function shareTrackingLink() {
    setStatus("");
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: "Locate Now tracking request",
          text: "Open this secure, expiring link to share your live location.",
          url,
        });
        setStatus("Share complete.");
        onShared?.();
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
      }
    }

    try {
      await navigator.clipboard.writeText(url);
      setStatus("Sharing is unavailable here, so the link was copied.");
      onShared?.();
    } catch {
      setStatus("Could not open sharing. Copy the link above instead.");
    }
  }

  function downloadQrCode() {
    const svg = qrContainer.current?.querySelector("svg");
    if (!svg) return;

    const serialized = new XMLSerializer().serializeToString(svg);
    const blob = new Blob([serialized], {
      type: "image/svg+xml;charset=utf-8",
    });
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = "locate-now-tracking-qr.svg";
    anchor.hidden = true;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
    setStatus("QR code downloaded.");
    onShared?.();
  }

  return (
    <div className="tracking-share-card">
      <div
        aria-label="QR code for the secure tracking link"
        className="tracking-qr"
        ref={qrContainer}
        role="img"
      >
        <QRCodeSVG
          bgColor="#ffffff"
          fgColor="#0f3d3a"
          level="M"
          marginSize={2}
          size={148}
          title="Scan to open the Locate Now tracking request"
          value={url}
        />
      </div>
      <div className="tracking-share-copy">
        <strong>Share from any device</strong>
        <p>
          Scan the QR code, open your phone&apos;s share sheet, or
          download the code for a printed dispatch note.
        </p>
        <div
          aria-label="Tracking link sharing options"
          className="tracking-share-actions"
          role="group"
        >
          <button
            className="secondary-action compact"
            onClick={shareTrackingLink}
            type="button"
          >
            <Share2 aria-hidden="true" size={16} />
            Share link
          </button>
          <button
            className="secondary-action compact"
            onClick={downloadQrCode}
            type="button"
          >
            <Download aria-hidden="true" size={16} />
            Download QR
          </button>
        </div>
        <span
          aria-live="polite"
          className="tracking-share-status"
        >
          {status}
        </span>
      </div>
    </div>
  );
}
