import { domainToASCII } from "node:url";

const FREE_EMAIL_DOMAINS = new Set([
  "aol.com",
  "gmail.com",
  "googlemail.com",
  "hotmail.com",
  "icloud.com",
  "live.com",
  "mail.com",
  "outlook.com",
  "proton.me",
  "protonmail.com",
  "yahoo.com",
  "ymail.com",
]);

export function normalizeUsdotNumber(value: string): string {
  const normalized = value.trim().toUpperCase().replace(/^USDOT/, "");
  const digits = normalized.replace(/[\s\-.,]/g, "");
  if (!/^\d{1,12}$/.test(digits)) {
    throw new Error("USDOT number must contain digits only.");
  }
  return digits;
}

export function normalizeDocketNumber(
  value: string,
  expectedPrefix?: "MC" | "MX" | "FF",
): string {
  const normalized = value
    .trim()
    .toUpperCase()
    .replace(/[\s\-.,]/g, "");
  const match = /^(MC|MX|FF)(\d{1,12})$/.exec(normalized);
  if (!match || (expectedPrefix && match[1] !== expectedPrefix)) {
    throw new Error(
      `Use ${expectedPrefix ?? "MC, MX, or FF"} followed by digits.`,
    );
  }
  return `${match[1]}${match[2]}`;
}

export function normalizeBusinessRegistration(value: string): string {
  const normalized = value
    .normalize("NFKC")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  if (normalized.length < 3 || normalized.length > 40) {
    throw new Error("Enter a valid business-registration number.");
  }
  return normalized;
}

export function normalizePhoneNumber(value: string): string {
  const compact = value.trim().replace(/[\s().-]/g, "");
  if (!/^\+[1-9]\d{7,14}$/.test(compact)) {
    throw new Error(
      "Use an international phone number beginning with + and country code.",
    );
  }
  return compact;
}

export function normalizeRegion(value: string): string {
  const normalized = value
    .normalize("NFKC")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, " ");
  if (normalized.length < 2 || normalized.length > 80) {
    throw new Error("Enter a valid state or province.");
  }
  return normalized;
}

export function normalizeEmailDomain(email: string): string | null {
  const at = email.trim().toLowerCase().lastIndexOf("@");
  if (at <= 0 || at === email.length - 1) return null;
  return normalizeCompanyDomain(email.slice(at + 1));
}

export function normalizeCompanyDomain(value: string): string | null {
  const candidate = value.trim().toLowerCase();
  if (!candidate) return null;

  let host = candidate;
  try {
    host = new URL(
      candidate.includes("://") ? candidate : `https://${candidate}`,
    ).hostname;
  } catch {
    return null;
  }

  const ascii = domainToASCII(host.replace(/\.$/, "")).toLowerCase();
  if (
    !ascii ||
    ascii.length > 253 ||
    !ascii.includes(".") ||
    !/^[a-z0-9.-]+$/.test(ascii) ||
    FREE_EMAIL_DOMAINS.has(ascii)
  ) {
    return null;
  }
  return ascii;
}

export function chooseVerifiedCompanyDomain(input: {
  businessEmail: string;
  website?: string | null;
}): string | null {
  const emailDomain = normalizeEmailDomain(input.businessEmail);
  const websiteDomain = input.website
    ? normalizeCompanyDomain(input.website)
    : null;
  if (emailDomain && websiteDomain && emailDomain === websiteDomain) {
    return emailDomain;
  }
  return emailDomain ?? websiteDomain;
}
