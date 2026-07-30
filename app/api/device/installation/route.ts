import { z } from "zod";
import {
  assertRateLimit,
  assertSameOrigin,
  getClientIp,
  getUserAgent,
  handleRouteError,
  jsonSuccess,
  readJson,
} from "@/lib/http";
import { assertDurableAuthRateLimit } from "@/lib/two-factor";
import {
  applyTrustedDeviceCookie,
  resolveOrCreateTrustedDevice,
} from "@/lib/trial/device";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const deviceSignalsSchema = z
  .object({
    timezone: z.string().trim().min(1).max(80),
    locale: z.string().trim().min(1).max(35),
    screenSizeBucket: z.enum([
      "SMALL",
      "MEDIUM",
      "LARGE",
      "XLARGE",
      "UNKNOWN",
    ]),
  })
  .strict();

const installationSchema = z
  .object({
    recoveryId: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{43}$/)
      .optional(),
    signals: deviceSignalsSchema,
  })
  .strict();

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const ipAddress = getClientIp(request);
    assertRateLimit(`device-installation:${ipAddress}`, {
      limit: 20,
      windowMs: 60 * 60 * 1_000,
    });
    await assertDurableAuthRateLimit(
      "device-installation-ip",
      ipAddress,
      { limit: 30, windowMs: 60 * 60 * 1_000 },
    );
    const input = await readJson(request, installationSchema, 4_096);
    const resolved = await resolveOrCreateTrustedDevice({
      request,
      recoveryId: input.recoveryId,
      signals: input.signals,
      ipAddress,
      userAgent: getUserAgent(request),
    });
    const response = jsonSuccess({
      recoveryId: resolved.recoveryId,
      trustStatus: resolved.device.trustStatus,
    });
    if (resolved.cookieToken) {
      applyTrustedDeviceCookie(response, resolved.cookieToken);
    }
    return response;
  } catch (error) {
    return handleRouteError(error);
  }
}
