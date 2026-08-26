import {
  DEMO_OPEN_STATUSES,
  demoSenderActionSchema,
  hashDemoAccessToken,
} from "@/lib/demo-session";
import {
  resolveDemoSession,
  serializeDemoSenderSession,
} from "@/lib/demo-session-server";
import {
  assertRateLimit,
  assertSameOrigin,
  getClientIp,
  handleRouteError,
  HttpError,
  jsonSuccess,
  readJson,
} from "@/lib/http";
import { DemoSession } from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function rateLimitSender(request: Request, token: string) {
  assertRateLimit(
    `demo-sender:${hashDemoAccessToken(token)}:${getClientIp(request)}`,
    { limit: 450, windowMs: 15 * 60 * 1_000 },
  );
}

export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    rateLimitSender(request, token);
    const { session } = await resolveDemoSession(token, "sender");
    return jsonSuccess({ session: serializeDemoSenderSession(session) });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    assertSameOrigin(request);
    rateLimitSender(request, token);
    await readJson(request, demoSenderActionSchema, 256);
    const { session, tokenHash } = await resolveDemoSession(token, "sender");

    if (
      ["ENDED", "STOPPED", "DECLINED", "EXPIRED", "ERROR"].includes(
        session.status,
      )
    ) {
      return jsonSuccess({
        session: serializeDemoSenderSession(session),
        duplicate: true,
      });
    }

    const now = new Date();
    const ended = await DemoSession.findOneAndUpdate(
      {
        _id: session._id,
        senderTokenHash: tokenHash,
        status: { $in: [...DEMO_OPEN_STATUSES] },
        expiresAt: { $gt: now },
      },
      {
        $set: {
          status: "ENDED",
          endedAt: now,
          latestLocation: null,
        },
      },
      { new: true },
    );
    if (!ended) {
      throw new HttpError(
        409,
        "DEMO_SESSION_CHANGED",
        "The demo session changed. Refresh and try again.",
      );
    }

    return jsonSuccess({
      session: serializeDemoSenderSession(ended, now),
      duplicate: false,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
