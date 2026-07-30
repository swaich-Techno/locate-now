import type { Metadata } from "next";
import { LegalDocument } from "@/components/legal-document";
import { legalPolicies } from "@/lib/legal-policies";
import "../legal.css";

export const metadata: Metadata = {
  title: legalPolicies.terms.title,
  description: legalPolicies.terms.description,
};

export default function TermsPage() {
  return <LegalDocument policy={legalPolicies.terms} />;
}
