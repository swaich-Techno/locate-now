import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  decryptIssuedTrackingToken,
  encryptIssuedTrackingToken,
  hashTrackingLinkIdempotencyKey,
} from "../lib/tracking-link-issuance";
import { TrackingLinkIssuance } from "../models/tracking-link-issuance";

const context = {
  companyId: "66a89b38f5d2ba34517b1001",
  trackingRequestId: "66a89b38f5d2ba34517b1002",
  idempotencyKeyHash: "a".repeat(64),
  tokenVersion: 4,
};

describe("tracking-link regeneration idempotency", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("encrypts recoverable link tokens with request-bound authenticated data", () => {
    vi.stubEnv(
      "TRACKING_LINK_ENCRYPTION_SECRET",
      "test-only-tracking-link-secret-at-least-32-characters",
    );
    const token = "r".repeat(43);
    const encrypted = encryptIssuedTrackingToken(token, context);

    expect(encrypted).not.toContain(token);
    expect(decryptIssuedTrackingToken(encrypted, context)).toBe(token);
    expect(() =>
      decryptIssuedTrackingToken(encrypted, {
        ...context,
        tokenVersion: context.tokenVersion + 1,
      }),
    ).toThrow();
  });

  it("HMACs client idempotency keys before persistence", () => {
    vi.stubEnv(
      "TRACKING_LINK_ENCRYPTION_SECRET",
      "test-only-tracking-link-secret-at-least-32-characters",
    );
    const raw = "4b202860-8cc0-48c7-9a27-80d4e74e402f";
    const hash = hashTrackingLinkIdempotencyKey(raw);

    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).not.toContain(raw);
  });

  it("enforces unique request-scoped replay keys and bounded retention", () => {
    const indexes = TrackingLinkIssuance.schema.indexes();
    expect(
      indexes.some(
        ([fields, options]) =>
          fields.companyId === 1 &&
          fields.trackingRequestId === 1 &&
          fields.idempotencyKeyHash === 1 &&
          options.unique === true,
      ),
    ).toBe(true);
    expect(
      indexes.some(
        ([fields, options]) =>
          fields.expiresAt === 1 && options.expireAfterSeconds === 0,
      ),
    ).toBe(true);
    expect(
      TrackingLinkIssuance.schema.path("encryptedToken")?.options.select,
    ).toBe(false);
    expect(
      TrackingLinkIssuance.schema.path("idempotencyKeyHash")?.options.select,
    ).toBe(false);
  });

  it("persists issuance in the same transaction as token rotation", () => {
    const route = readFileSync(
      join(
        process.cwd(),
        "app/api/requests/[id]/regenerate/route.ts",
      ),
      "utf8",
    );
    const client = readFileSync(
      join(process.cwd(), "app/dashboard/dashboard-client.tsx"),
      "utf8",
    );

    expect(route).toContain("TrackingLinkIssuance.create");
    expect(route).toContain("{ session: transaction }");
    expect(route).toContain("recoverIdempotentIssuance");
    expect(route).toContain("assertDurableAuthRateLimit");
    expect(client).toContain("regenerationIdempotencyKeys");
    expect(client).toContain("JSON.stringify({ idempotencyKey })");
  });
});
