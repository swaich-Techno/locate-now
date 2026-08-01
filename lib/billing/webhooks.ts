/* eslint-disable @typescript-eslint/no-explicit-any */
import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import { dbConnect } from "@/lib/db";
import { HttpError, jsonSuccess } from "@/lib/http";
import { PaymentWebhookEvent } from "@/models/billing";
import {
  completeProviderPayment,
  markPaymentFailed,
  markProviderSubscriptionCancelled,
  recordProviderRefund,
  renewProviderSubscription,
  type ProviderBillingEventContext,
} from "./service";
import {
  validateRazorpayWebhookSignature,
  validateStripeWebhookSignature,
} from "./providers";

export type WebhookProvider = "stripe" | "razorpay";

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function stripeSubscriptionId(object: Record<string, any>): string {
  return stringValue(object.subscription) ||
    stringValue(object.parent?.subscription_details?.subscription) ||
    stringValue(object.lines?.data?.[0]?.subscription) ||
    "";
}

function stripePaymentIntentId(object: Record<string, any>): string {
  return stringValue(object.payment_intent) ||
    stringValue(object.payment?.payment_intent) ||
    stringValue(object.payments?.data?.[0]?.payment?.payment_intent) ||
    stringValue(object.charge) ||
    "";
}

function providerDate(value: unknown, fallback: Date): Date {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return fallback;
  const candidate = new Date(seconds * 1_000);
  const earliest = Date.UTC(2000, 0, 1);
  const latest = fallback.getTime() + 24 * 60 * 60 * 1_000;
  return candidate.getTime() >= earliest && candidate.getTime() <= latest
    ? candidate
    : fallback;
}

function providerEventContext(input: {
  provider: WebhookProvider;
  eventId: string;
  eventType: string;
  payload: Record<string, any>;
  receivedAt: Date;
}): ProviderBillingEventContext {
  const object = input.payload.data?.object ?? {};
  const razorpayEntity =
    input.payload.payload?.subscription?.entity ??
    input.payload.payload?.payment?.entity ??
    input.payload.payload?.payment_link?.entity ??
    {};
  const source = input.provider === "stripe" ? object : razorpayEntity;
  const period = object.lines?.data?.[0]?.period ?? {};
  const periodStart =
    source.current_period_start ?? source.current_start ?? period.start;
  const periodEnd =
    source.current_period_end ?? source.current_end ?? period.end;
  return {
    eventId: input.eventId,
    eventType: input.eventType,
    occurredAt: providerDate(
      input.payload.created ?? source.created_at,
      input.receivedAt,
    ),
    ...(periodStart
      ? { periodStart: providerDate(periodStart, input.receivedAt) }
      : {}),
    ...(periodEnd
      ? { periodEnd: providerDate(periodEnd, input.receivedAt) }
      : {}),
  };
}

async function processStripeEvent(
  eventType: string,
  payload: Record<string, any>,
  providerEvent: ProviderBillingEventContext,
): Promise<"PROCESSED" | "IGNORED"> {
  const object = payload.data?.object ?? {};
  if (eventType === "checkout.session.completed") {
    const providerSubscriptionId = stripeSubscriptionId(object);
    await completeProviderPayment(
      "STRIPE",
      String(object.id),
      stripePaymentIntentId(object) ||
        providerSubscriptionId ||
        String(object.id),
      providerSubscriptionId || undefined,
      providerEvent,
    );
    return "PROCESSED";
  }
  if (eventType === "invoice.paid") {
    const providerSubscriptionId = stripeSubscriptionId(object);
    const providerPaymentId =
      stripePaymentIntentId(object) || String(object.id);
    const completed = providerSubscriptionId
      ? await completeProviderPayment(
          "STRIPE",
          providerSubscriptionId,
          providerPaymentId,
          providerSubscriptionId,
          providerEvent,
        )
      : null;
    if (!completed && providerSubscriptionId) {
      await renewProviderSubscription({
        provider: "STRIPE",
        providerSubscriptionId,
        providerPaymentId,
        amount:
          typeof object.amount_paid === "number"
            ? object.amount_paid / 100
            : undefined,
        currency: object.currency,
        providerEvent,
      });
    }
    return "PROCESSED";
  }
  if (eventType === "invoice.payment_failed") {
    const providerSubscriptionId = stripeSubscriptionId(object);
    if (providerSubscriptionId) {
      await markPaymentFailed(
        "STRIPE",
        providerSubscriptionId,
        providerEvent,
      );
    }
    return "PROCESSED";
  }
  if (
    ["charge.refunded", "refund.created", "refund.updated"].includes(
      eventType,
    )
  ) {
    const refundObject =
      eventType === "charge.refunded"
        ? (object.refunds?.data?.[0] ?? object)
        : object;
    const providerPaymentId =
      stringValue(object.payment_intent) ||
      stringValue(refundObject.payment_intent) ||
      stringValue(refundObject.payment);
    if (providerPaymentId && refundObject.id) {
      await recordProviderRefund({
        provider: "STRIPE",
        providerPaymentId,
        providerRefundId: String(refundObject.id),
        amount:
          typeof refundObject.amount === "number"
            ? refundObject.amount / 100
            : typeof object.amount_refunded === "number"
              ? object.amount_refunded / 100
              : undefined,
        currency: refundObject.currency ?? object.currency,
        reason: refundObject.reason,
        succeeded:
          eventType === "charge.refunded" ||
          refundObject.status === "succeeded",
      });
    }
    return "PROCESSED";
  }
  if (eventType === "customer.subscription.deleted") {
    await markProviderSubscriptionCancelled(
      "STRIPE",
      String(object.id),
      providerEvent,
    );
    return "PROCESSED";
  }
  return "IGNORED";
}

async function processRazorpayEvent(
  eventType: string,
  payload: Record<string, any>,
  providerEvent: ProviderBillingEventContext,
): Promise<"PROCESSED" | "IGNORED"> {
  const subscription = payload.payload?.subscription?.entity;
  const paymentLink = payload.payload?.payment_link?.entity;
  const payment = payload.payload?.payment?.entity;
  const refund = payload.payload?.refund?.entity;
  const reference = String(
    subscription?.id ??
      paymentLink?.id ??
      payment?.notes?.checkoutId ??
      "",
  );
  if (
    [
      "subscription.activated",
      "subscription.charged",
      "payment_link.paid",
      "payment.captured",
    ].includes(eventType)
  ) {
    const providerPaymentId = String(
      payment?.id ?? subscription?.id ?? paymentLink?.id,
    );
    const completed = reference
      ? await completeProviderPayment(
          "RAZORPAY",
          reference,
          providerPaymentId,
          subscription?.id,
          providerEvent,
        )
      : null;
    if (
      !completed &&
      eventType === "subscription.charged" &&
      subscription?.id
    ) {
      await renewProviderSubscription({
        provider: "RAZORPAY",
        providerSubscriptionId: String(subscription.id),
        providerPaymentId,
        amount:
          typeof payment?.amount === "number"
            ? payment.amount / 100
            : undefined,
        currency: payment?.currency,
        providerEvent,
      });
    }
    return "PROCESSED";
  }
  if (
    ["payment.failed", "subscription.pending", "subscription.halted"].includes(
      eventType,
    )
  ) {
    if (reference) {
      await markPaymentFailed("RAZORPAY", reference, providerEvent);
    }
    return "PROCESSED";
  }
  if (["refund.created", "refund.processed"].includes(eventType)) {
    if (refund?.id && refund?.payment_id) {
      await recordProviderRefund({
        provider: "RAZORPAY",
        providerPaymentId: String(refund.payment_id),
        providerRefundId: String(refund.id),
        amount:
          typeof refund.amount === "number"
            ? refund.amount / 100
            : undefined,
        currency: refund.currency,
        reason: refund.notes?.reason,
        succeeded:
          eventType === "refund.processed" ||
          refund.status === "processed",
      });
    }
    return "PROCESSED";
  }
  if (eventType === "subscription.cancelled") {
    if (reference) {
      await markProviderSubscriptionCancelled(
        "RAZORPAY",
        reference,
        providerEvent,
      );
    }
    return "PROCESSED";
  }
  return "IGNORED";
}

export async function handlePaymentWebhook(
  request: NextRequest,
  provider: WebhookProvider,
) {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (
    Number.isFinite(contentLength) &&
    contentLength > 1_000_000
  ) {
    throw new HttpError(
      413,
      "WEBHOOK_TOO_LARGE",
      "Webhook payload is too large.",
    );
  }
  const rawBody = await request.text();
  if (Buffer.byteLength(rawBody, "utf8") > 1_000_000) {
    throw new HttpError(
      413,
      "WEBHOOK_TOO_LARGE",
      "Webhook payload is too large.",
    );
  }

  const signatureValid =
    provider === "stripe"
      ? validateStripeWebhookSignature(
          rawBody,
          request.headers.get("stripe-signature"),
        )
      : validateRazorpayWebhookSignature(
          rawBody,
          request.headers.get("x-razorpay-signature"),
        );
  if (!signatureValid) {
    throw new HttpError(
      400,
      "INVALID_WEBHOOK_SIGNATURE",
      "Webhook signature validation failed.",
    );
  }

  let payload: Record<string, any>;
  try {
    payload = JSON.parse(rawBody) as Record<string, any>;
  } catch {
    throw new HttpError(
      400,
      "INVALID_WEBHOOK_PAYLOAD",
      "Webhook payload is invalid JSON.",
    );
  }

  const providerName = provider === "stripe" ? "STRIPE" : "RAZORPAY";
  const payloadHash = createHash("sha256").update(rawBody).digest("hex");
  const externalEventId = String(
    payload.id ??
      request.headers.get("x-razorpay-event-id") ??
      payloadHash,
  );
  const eventType = String(payload.type ?? payload.event ?? "unknown");
  const receivedAt = new Date();
  const providerEvent = providerEventContext({
    provider,
    eventId: externalEventId,
    eventType,
    payload,
    receivedAt,
  });
  await dbConnect();

  let event = await PaymentWebhookEvent.findOneAndUpdate(
    { provider: providerName, externalEventId },
    {
      $setOnInsert: {
        provider: providerName,
        externalEventId,
        eventType,
        payloadHash,
        status: "RECEIVED",
        attempts: 0,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
  if (event.payloadHash !== payloadHash) {
    throw new HttpError(
      409,
      "WEBHOOK_PAYLOAD_MISMATCH",
      "This webhook event ID was already received with a different payload.",
    );
  }
  if (["PROCESSED", "IGNORED"].includes(event.status)) {
    return jsonSuccess({
      received: true,
      duplicate: true,
      status: event.status,
    });
  }

  const staleBefore = new Date(Date.now() - 5 * 60 * 1000);
  event = await PaymentWebhookEvent.findOneAndUpdate(
    {
      _id: event._id,
      $or: [
        { status: { $in: ["RECEIVED", "FAILED"] } },
        { status: "PROCESSING", updatedAt: { $lt: staleBefore } },
      ],
    },
    {
      $set: { status: "PROCESSING", error: null },
      $inc: { attempts: 1 },
    },
    { new: true },
  );
  if (!event) {
    return jsonSuccess(
      { received: true, duplicate: true, status: "PROCESSING" },
      202,
    );
  }

  try {
    const status =
      provider === "stripe"
        ? await processStripeEvent(eventType, payload, providerEvent)
        : await processRazorpayEvent(eventType, payload, providerEvent);
    event.status = status;
    event.processedAt = new Date();
    await event.save();
    return jsonSuccess({
      received: true,
      duplicate: false,
      status,
    });
  } catch (error) {
    event.status = "FAILED";
    event.error =
      error instanceof Error
        ? error.message.slice(0, 2000)
        : "Webhook processing failed";
    await event.save();
    throw error;
  }
}
