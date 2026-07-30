import type { Metadata } from "next";
import { LegalDocument } from "@/components/legal-document";
import { legalPolicies } from "@/lib/legal-policies";
import "../legal.css";

export const metadata: Metadata = {
  title: legalPolicies.privacy.title,
  description: legalPolicies.privacy.description,
};

export default function PrivacyPage() {
  return <LegalDocument policy={legalPolicies.privacy} />;
}
