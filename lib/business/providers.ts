import type { BusinessType } from "./types";

export interface BusinessVerificationInput {
  country: string;
  businessType: BusinessType;
  legalBusinessName: string;
  dbaName?: string | null;
  normalizedUsdotNumber?: string | null;
  normalizedMcNumber?: string | null;
  normalizedMxNumber?: string | null;
  normalizedFfNumber?: string | null;
  stateOrProvince: string;
}

export interface BusinessVerificationResult {
  provider: "MANUAL" | "FMCSA";
  status: "MANUAL_REVIEW" | "VERIFIED" | "REJECTED";
  riskScore: number;
  matchedFields: string[];
  mismatchedFields: string[];
  reason: string;
  providerReference?: string;
}

export interface BusinessVerificationProvider {
  verify(
    input: BusinessVerificationInput,
  ): Promise<BusinessVerificationResult>;
}

export class ManualBusinessVerificationProvider
  implements BusinessVerificationProvider
{
  async verify(
    input: BusinessVerificationInput,
  ): Promise<BusinessVerificationResult> {
    void input;
    return {
      provider: "MANUAL",
      status: "MANUAL_REVIEW",
      riskScore: 0,
      matchedFields: [],
      mismatchedFields: [],
      reason:
        "Automatic business verification is not configured. A platform administrator must review this business.",
    };
  }
}

export class FmcsaBusinessVerificationProvider
  implements BusinessVerificationProvider
{
  async verify(
    input: BusinessVerificationInput,
  ): Promise<BusinessVerificationResult> {
    const endpoint = process.env.FMCSA_VERIFICATION_API_URL?.trim();
    const apiKey = process.env.FMCSA_VERIFICATION_API_KEY?.trim();
    if (!endpoint || !apiKey) {
      return new ManualBusinessVerificationProvider().verify(input);
    }

    // An approved FMCSA/data-provider contract must define its response
    // schema before network verification is enabled. Never scrape public FMCSA
    // pages from an interactive signup request.
    return {
      provider: "FMCSA",
      status: "MANUAL_REVIEW",
      riskScore: 0,
      matchedFields: [],
      mismatchedFields: [],
      reason:
        "FMCSA provider credentials are present, but the approved response adapter has not been configured.",
    };
  }
}

export function configuredBusinessVerificationProvider():
  BusinessVerificationProvider {
  if (
    process.env.FMCSA_VERIFICATION_API_URL?.trim() &&
    process.env.FMCSA_VERIFICATION_API_KEY?.trim()
  ) {
    return new FmcsaBusinessVerificationProvider();
  }
  return new ManualBusinessVerificationProvider();
}
