import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const requestRoute = readFileSync(
  new URL("../app/api/requests/route.ts", import.meta.url),
  "utf8",
);
const trackingRoute = readFileSync(
  new URL("../app/api/track/[token]/route.ts", import.meta.url),
  "utf8",
);
const billingService = readFileSync(
  new URL("../lib/billing/service.ts", import.meta.url),
  "utf8",
).replaceAll("\r\n", "\n");
const recipientClient = readFileSync(
  new URL("../app/track/[token]/tracking-client.tsx", import.meta.url),
  "utf8",
);
const trialService = readFileSync(
  new URL("../lib/trial/service.ts", import.meta.url),
  "utf8",
);

describe("database consistency contracts", () => {
  it("commits request creation, usage consumption, and audit together", () => {
    expect(requestRoute).toContain("transaction.withTransaction");
    expect(requestRoute).toContain("TrackingRequest.create(");
    expect(requestRoute).toContain("billingGuard(");
    expect(requestRoute).toContain("{ session: transaction }");
    expect(requestRoute).not.toContain("TrackingRequest.deleteOne");
  });

  it("keeps usage and add-on writes on the supplied transaction session", () => {
    expect(billingService).toContain("session?: ClientSession");
    expect(billingService).toContain(
      "consumeLocationRequest(\n  companyId: string,\n  idempotencyKey: string,",
    );
    expect(billingService).toContain(
      "usage.save(session ? { session } : undefined)",
    );
    expect(billingService).toContain(
      "item.save(session ? { session } : undefined)",
    );
  });

  it("commits an idempotent ping and latest snapshot atomically", () => {
    expect(trackingRoute).toContain("LocationPing.create(");
    expect(trackingRoute).toContain("activeTrackingDeliveryMutation");
    expect(trackingRoute).toContain(
      "TrackingRequest.updateOne(",
    );
    expect(trackingRoute).toContain("{ session: transaction }");
    expect(trackingRoute).not.toContain("createdPingId");
  });

  it("commits eligible trial activation, claims, risk, and audit together", () => {
    expect(trialService).toContain("transaction.withTransaction");
    expect(trialService).toContain("startTrialSubscription(");
    expect(trialService).toContain("TrialIdentity.updateMany(");
    expect(trialService).toContain("TrialRiskEvent.findOneAndUpdate(");
    expect(trialService).toContain("{ session: transaction }");
  });

  it("uses cursor loading and never aggregates ping history for the dashboard", () => {
    expect(requestRoute).toContain("nextCursor");
    expect(requestRoute).toContain("input.cursor");
    expect(requestRoute).toContain("item.latestLocation");
    expect(requestRoute).not.toContain("LocationPing.aggregate");
  });

  it("invalidates in-flight queue writes when consent or token scope changes", () => {
    expect(recipientClient).toContain("nextAssignment.tokenVersion");
    expect(recipientClient).toContain("queueEpochRef.current += 1");
    expect(recipientClient).toContain("pendingQueueWritesRef.current");
    expect(recipientClient).toContain("clearStaleTrackingQueues");
    expect(recipientClient).toContain("await invalidateAndClearQueue()");
    expect(recipientClient).toContain('completionMode ? { completionMode }');
    expect(recipientClient).not.toContain(
      'handleGeolocationError(geoError: GeolocationPositionError) {\n    stopRef.current = true;\n    stopWatcher();\n    await invalidateAndClearQueue();\n    await sendRecipientAction("STOP_SHARING")',
    );
  });
});
