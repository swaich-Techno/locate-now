import Link from "next/link";
import { LocateFixed } from "lucide-react";

type BrandProps = {
  compact?: boolean;
  inverse?: boolean;
};

export function Brand({ compact = false, inverse = false }: BrandProps) {
  return (
    <Link
      className={`ln-brand${compact ? " is-compact" : ""}${
        inverse ? " is-inverse" : ""
      }`}
      href="/"
      aria-label="Locate Now home"
    >
      <span className="ln-brand-mark" aria-hidden="true">
        <LocateFixed size={22} strokeWidth={2} />
      </span>
      <span className="ln-brand-wordmark">
        <strong>Locate Now</strong>
        {!compact && <small>Live location, made clear</small>}
      </span>
    </Link>
  );
}
