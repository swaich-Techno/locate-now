import type { NextRequest } from "next/server";
import { billingRouteError } from "@/lib/billing/api";
import {
  handlePaymentWebhook,
  type WebhookProvider,
} from "@/lib/billing/webhooks";
import { HttpError } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ provider: string }> };

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const provider = (await context.params).provider.toLowerCase();
    if (provider !== "stripe" && provider !== "razorpay") {
      throw new HttpError(
        404,
        "WEBHOOK_PROVIDER_NOT_FOUND",
        "Webhook provider not found.",
      );
    }
    return await handlePaymentWebhook(
      request,
      provider as WebhookProvider,
    );
  } catch (error) {
    return billingRouteError(error);
  }
}
