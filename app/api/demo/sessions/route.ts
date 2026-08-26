import {
  createDemoAccessToken,
  demoCreateSchema,
  demoSessionExpiresAt,
  hashDemoAccessToken,
} from "@/lib/demo-session";
import { dbConnect } from "@/lib/db";
import {
  assertRateLimit,
  assertSameOrigin,
  getClientIp,
  handleRouteError,
  HttpError,
  isMongoDuplicateKey,
  jsonSuccess,
  readJson,
} from "@/lib/http";
import { assertDurableAuthRateLimit } from "@/lib/two-factor";
import { DemoSession } from "@/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const ipAddress = getClientIp(request);
    assertRateLimit(`demo-create:${ipAddress}`, {
      limit: 10,
      windowMs: 60 * 60 * 1_000,
    });
    await assertDurableAuthRateLimit("demo-create", ipAddress, {
      limit: 10,
      windowMs: 60 * 60 * 1_000,
    });
    await readJson(request, demoCreateSchema, 256);
    await dbConnect();
    await DemoSession.init();

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const senderToken = createDemoAccessToken();
      const recipientToken = createDemoAccessToken();
      const expiresAt = demoSessionExpiresAt();
      try {
        await DemoSession.create({
          senderTokenHash: hashDemoAccessToken(senderToken),
          recipientTokenHash: hashDemoAccessToken(recipientToken),
          status: "CREATED",
          expiresAt,
        });
        return jsonSuccess(
          {
            senderToken,
            recipientPath: `/demo/share/${recipientToken}`,
            expiresAt: expiresAt.toISOString(),
          },
          201,
        );
      } catch (error) {
        if (!isMongoDuplicateKey(error)) throw error;
      }
    }

    throw new HttpError(
      503,
      "DEMO_SESSION_UNAVAILABLE",
      "A secure demo link could not be created. Please try again.",
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
