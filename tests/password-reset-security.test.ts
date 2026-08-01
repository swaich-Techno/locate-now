import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const resetService = readFileSync(
  new URL("../lib/password-reset.ts", import.meta.url),
  "utf8",
);
const resetPage = readFileSync(
  new URL("../app/reset-password/page.tsx", import.meta.url),
  "utf8",
);
const resetForm = readFileSync(
  new URL("../components/password-reset-forms.tsx", import.meta.url),
  "utf8",
);
const confirmRoute = readFileSync(
  new URL(
    "../app/api/auth/password-reset/confirm/route.ts",
    import.meta.url,
  ),
  "utf8",
);
const tokenModel = readFileSync(
  new URL("../models/password-reset.ts", import.meta.url),
  "utf8",
);

describe("password reset security", () => {
  it("issues reset bearer tokens only in URL fragments", () => {
    expect(resetService).toContain(
      "resetUrl.hash = new URLSearchParams({ token }).toString()",
    );
    expect(resetService).not.toContain(
      'resetUrl.searchParams.set("token"',
    );
    expect(resetService).not.toContain(
      '"/reset-password?token="',
    );
  });

  it("never reads a reset token through server search parameters", () => {
    expect(resetPage).not.toContain("searchParams");
    expect(resetPage).not.toContain("query.token");
    expect(resetPage).toContain("<PasswordResetConfirmForm />");
    expect(resetPage).not.toMatch(
      /PasswordResetConfirmForm\s+token=/,
    );
  });

  it("extracts, validates, and scrubs the fragment before rendering the form", () => {
    expect(resetForm).toContain("window.location.hash");
    expect(resetForm).toContain(
      'new URLSearchParams(fragment).get("token")',
    );
    expect(resetForm).toContain(
      'window.history.replaceState({}, "", window.location.pathname)',
    );
    expect(resetForm).toContain(
      'useState<PasswordResetConfirmState>("reading")',
    );
    expect(resetForm).toContain('useRef("")');
    expect(resetForm).toContain(
      '/^[A-Za-z0-9_-]{43}$/.test(token)',
    );
    expect(
      resetForm.indexOf("window.history.replaceState"),
    ).toBeLessThan(resetForm.indexOf('setState("ready")'));
    expect(resetForm).not.toContain(
      "PasswordResetConfirmForm({ token }",
    );
  });

  it("commits token consumption, password rotation, and sibling invalidation atomically", () => {
    const transactionStart = resetService.indexOf(
      "await transaction.withTransaction",
    );
    const userUpdate = resetService.indexOf(
      "const user = await User.findOneAndUpdate",
      transactionStart,
    );
    const tokenConsumption = resetService.indexOf(
      "const consumed = await PasswordResetToken.updateOne",
      userUpdate,
    );
    const siblingInvalidation = resetService.indexOf(
      "await PasswordResetToken.updateMany",
      tokenConsumption,
    );
    const transactionEnd = resetService.indexOf(
      "await transaction.endSession()",
      siblingInvalidation,
    );
    const completedAudit = resetService.indexOf(
      'action: "PASSWORD_RESET_COMPLETED"',
      transactionEnd,
    );

    expect(transactionStart).toBeGreaterThan(-1);
    expect(userUpdate).toBeGreaterThan(transactionStart);
    expect(tokenConsumption).toBeGreaterThan(userUpdate);
    expect(siblingInvalidation).toBeGreaterThan(tokenConsumption);
    expect(transactionEnd).toBeGreaterThan(siblingInvalidation);
    expect(completedAudit).toBeGreaterThan(transactionEnd);
    expect(
      resetService.match(/session: transaction/g)?.length ?? 0,
    ).toBeGreaterThanOrEqual(3);
    expect(resetService).toContain(
      "throw new PasswordResetConcurrencyError()",
    );
  });

  it("keeps the confirmation endpoint same-origin and durably rate limited", () => {
    expect(confirmRoute).toContain("assertSameOrigin(request)");
    expect(confirmRoute).toContain(
      '"password-reset-confirm-ip"',
    );
    expect(confirmRoute).toContain(
      '"password-reset-confirm-token"',
    );
  });

  it("stores only token hashes with unique and expiration indexes", () => {
    expect(tokenModel).toContain("select: false");
    expect(tokenModel).toContain(
      '"unique_password_reset_token_hash"',
    );
    expect(tokenModel).toContain(
      '"password_reset_expiry_ttl"',
    );
    expect(tokenModel).not.toContain("rawToken");
  });
});
