type SafeLogLevel = "warn" | "error";

export function logStructuredEvent(input: {
  level: SafeLogLevel;
  event: string;
  code?: string;
  status?: number;
  errorName?: string;
}): void {
  const entry = JSON.stringify({
    timestamp: new Date().toISOString(),
    service: "locate-now",
    ...input,
  });
  if (input.level === "warn") console.warn(entry);
  else console.error(entry);
}
