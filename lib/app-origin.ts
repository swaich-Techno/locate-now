const LOCAL_APP_ORIGIN = "http://localhost:3000";

type AppOriginEnvironment = {
  NEXT_PUBLIC_APP_URL?: string;
  VERCEL_URL?: string;
  NODE_ENV?: string;
  NEXT_PHASE?: string;
};

function parseOrigin(value: string, defaultProtocol?: "https:"): string {
  const candidate =
    defaultProtocol && !/^https?:\/\//i.test(value)
      ? `${defaultProtocol}//${value}`
      : value;
  const parsed = new URL(candidate);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("The application origin must use HTTP or HTTPS.");
  }
  return parsed.origin;
}

export function resolveAppOrigin(
  environment: AppOriginEnvironment = process.env,
): string {
  const configuredOrigin = environment.NEXT_PUBLIC_APP_URL?.trim();
  if (configuredOrigin) return parseOrigin(configuredOrigin);

  const vercelOrigin = environment.VERCEL_URL?.trim();
  if (vercelOrigin) return parseOrigin(vercelOrigin, "https:");

  if (
    environment.NODE_ENV !== "production" ||
    environment.NEXT_PHASE === "phase-production-build"
  ) {
    return LOCAL_APP_ORIGIN;
  }

  throw new Error("A hosted application origin is not configured.");
}
