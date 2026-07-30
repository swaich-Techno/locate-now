import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LegalDocument } from "@/components/legal-document";
import { legalPolicies } from "@/lib/legal-policies";
import "../../legal.css";

type LegalPageProps = {
  params: Promise<{ policy: string }>;
};

export function generateStaticParams() {
  return Object.keys(legalPolicies)
    .filter((slug) => slug !== "terms" && slug !== "privacy")
    .map((policy) => ({ policy }));
}

export async function generateMetadata({
  params,
}: LegalPageProps): Promise<Metadata> {
  const { policy: slug } = await params;
  const policy = legalPolicies[slug];
  if (!policy || slug === "terms" || slug === "privacy") return {};
  return {
    title: policy.title,
    description: policy.description,
  };
}

export default async function LegalPolicyPage({ params }: LegalPageProps) {
  const { policy: slug } = await params;
  const policy = legalPolicies[slug];
  if (!policy || slug === "terms" || slug === "privacy") notFound();
  return <LegalDocument policy={policy} />;
}
