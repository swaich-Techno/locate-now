export type LegalPolicySection = {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
};

export type LegalPolicy = {
  slug: string;
  eyebrow: string;
  title: string;
  description: string;
  summary: string;
  sections: LegalPolicySection[];
};

const prohibitedUses = [
  "Stalking, covert tracking, harassment, intimidation, or personal surveillance.",
  "Tracking without a clear lawful business purpose and the recipient’s informed consent.",
  "Tracking a minor without documented lawful authority and appropriate consent.",
  "Deceptive link sharing, impersonation, or misrepresenting who is requesting location.",
  "Selling, brokering, or disclosing location information for unrelated purposes.",
  "Using Locate Now outside legitimate trucking, fleet, roadside, towing, recovery, or commercial repair operations.",
];

export const legalPolicies: Record<string, LegalPolicy> = {
  terms: {
    slug: "terms",
    eyebrow: "TERMS OF SERVICE",
    title: "Commercial terms for responsible location requests.",
    description: "Locate Now Terms of Service structure for legal review.",
    summary:
      "These terms govern business accounts and authorized users of Locate Now. They are a launch-ready structure, but must be reviewed and completed by qualified counsel before commercial use.",
    sections: [
      {
        heading: "Eligibility and business verification",
        paragraphs: [
          "The service is offered only to legitimate trucking, fleet, roadside-assistance, towing, recovery, and commercial truck-repair businesses. The operator may request evidence, place an application in manual review, restrict access, or suspend an account when business identity or authority cannot be confirmed.",
          "The person applying represents that they are authorized to accept these terms and operate the account for the named business.",
        ],
      },
      {
        heading: "Consent-based location requests",
        paragraphs: [
          "A recipient must take an affirmative action before browser location permission is requested. A company must explain the operational reason for each request and must not use the service for covert monitoring.",
          "A recipient may stop location transmission from their device at any time. Only an authorized sender can close, complete, archive, expire, or regenerate the service request.",
        ],
      },
      {
        heading: "Account and link responsibility",
        paragraphs: [
          "Account administrators are responsible for their users, role assignments, entered job data, and secure distribution of tracking links. Passwords, two-factor recovery material, and active links must be protected from unauthorized access.",
        ],
      },
      {
        heading: "Subscriptions, cancellation, and availability",
        paragraphs: [
          "Plan allowances, local currency, taxes, renewal, downgrade, cancellation, refund, and add-on rules shown at checkout form part of the applicable order. Free Trial and Starter do not support add-on activation.",
          "Browser geolocation depends on the recipient’s device, permission, network, operating system, and foreground-tab behavior. Locate Now is not an emergency, dispatch-to-911, life-safety, or guaranteed background-tracking system.",
        ],
      },
      {
        heading: "Prohibited conduct",
        paragraphs: [
          "The following conduct is outside the permitted service and may result in immediate restriction, evidence preservation, or account suspension.",
        ],
        bullets: prohibitedUses,
      },
      {
        heading: "Legal completion required",
        paragraphs: [
          "Before commercial launch, counsel must complete governing law, dispute process, warranty disclaimer, limitation of liability, indemnity, service-level commitments, notice addresses, age/authority requirements, and jurisdiction-specific consumer or privacy clauses.",
        ],
      },
    ],
  },
  privacy: {
    slug: "privacy",
    eyebrow: "PRIVACY POLICY",
    title: "Consent, limited collection, and accountable access.",
    description: "Locate Now privacy policy structure for legal review.",
    summary:
      "This policy explains the product’s intended data practices. Controller identity, contact details, international-transfer terms, and jurisdiction-specific disclosures must be completed by qualified privacy counsel before launch.",
    sections: [
      {
        heading: "Information collected",
        paragraphs: [
          "Business accounts may provide legal and trade names, business category, work contact details, registration identifiers, authorized-representative information, verification evidence, users, roles, branches, security settings, support records, and billing records.",
          "With recipient consent, a request may collect latitude, longitude, accuracy, altitude, speed, heading, capture and receipt times, device-scoped event identifiers, connection state, and the request context supplied by the business.",
        ],
      },
      {
        heading: "Purposes and lawful basis",
        paragraphs: [
          "Data is used to verify eligible businesses, secure accounts, fulfill consent-based service requests, show operational status, enforce plans and trial fairness, prevent fraud, provide support, maintain audit records, and meet documented legal obligations.",
          "The customer business is responsible for identifying its applicable lawful basis and notices. Recipient consent to browser GPS does not replace every legal obligation that may apply to the customer.",
        ],
      },
      {
        heading: "Trial and device integrity",
        paragraphs: [
          "Trial eligibility uses keyed hashes of verified business signals and a trusted browser installation. Limited browser, operating-system, device-category, timezone, locale, screen-bucket, and hashed network signals may support risk review. Locate Now does not use canvas, audio, or font fingerprinting for this purpose, and shared IP addresses are not a sole denial reason.",
        ],
      },
      {
        heading: "Sharing and service providers",
        paragraphs: [
          "Data may be processed by contracted hosting, database, email, payment, verification, private-file-storage, malware-scanning, support, and optional mapping providers under appropriate terms. Verification files must remain private and use short-lived signed access.",
          "Location information is not sold. Customers must not sell it or disclose it for unrelated purposes.",
        ],
      },
      {
        heading: "Retention, security, and rights",
        paragraphs: [
          "Location records expire under the configured plan and documented retention schedule. Verification, security, audit, billing, and legal records may use separate periods. Access is tenant-scoped, active tracking tokens are stored as one-way hashes, and sensitive identifiers are minimized.",
          "Applicable rights may include access, correction, deletion, restriction, objection, portability, appeal, or consent withdrawal. The operator must publish a verified rights-request channel and jurisdiction-specific response procedure before launch.",
        ],
      },
    ],
  },
  "location-consent": {
    slug: "location-consent",
    eyebrow: "LOCATION CONSENT NOTICE",
    title: "What happens when a recipient chooses to share.",
    description: "Locate Now recipient location consent notice.",
    summary:
      "This notice is designed to appear with a specific request. It must be adapted to the customer’s role and jurisdiction by qualified counsel before commercial launch.",
    sections: [
      {
        heading: "Before location starts",
        paragraphs: [
          "Locate Now displays the verified requesting business, service or job context, unit information, reason, requested duration, expiration, and available support contact. The browser permission prompt is not triggered until the recipient presses a sharing button.",
        ],
      },
      {
        heading: "Information sent",
        paragraphs: [
          "Depending on device availability, the browser may send latitude, longitude, accuracy, capture time, altitude, heading, speed, and connection/event information associated with the request. The requesting company can view the current position and entitled history.",
        ],
      },
      {
        heading: "Recipient control",
        paragraphs: [
          "The recipient may use “Stop sharing from this device” or revoke browser permission. That stops transmission and clears unsent events on that device, but the service request remains open until its authorized sender closes it. The recipient may restart while the request and link remain valid.",
        ],
      },
      {
        heading: "Browser limitation",
        paragraphs: [
          "Mobile operating systems may suspend foreground browser tracking when the page is backgrounded or the screen locks. A stale or offline status does not prove where a person is or whether they intentionally stopped. Locate Now is not an emergency system.",
        ],
      },
    ],
  },
  "acceptable-use": {
    slug: "acceptable-use",
    eyebrow: "ACCEPTABLE USE POLICY",
    title: "Use Locate Now only for legitimate commercial operations.",
    description: "Locate Now acceptable use policy structure.",
    summary:
      "Customers must limit the service to transparent, lawful, consent-based trucking, fleet, roadside, towing, recovery, and commercial repair workflows.",
    sections: [
      {
        heading: "Permitted purpose",
        paragraphs: [
          "Examples include coordinating a roadside technician, confirming a commercial unit location, supporting towing or recovery dispatch, managing an active fleet-service call, or sharing an ETA in a documented business workflow.",
        ],
      },
      {
        heading: "Prohibited use",
        paragraphs: [
          "The platform must never be repurposed as a consumer surveillance product.",
        ],
        bullets: prohibitedUses,
      },
      {
        heading: "Technical misuse",
        paragraphs: [
          "Do not bypass access controls, probe other tenants, automate abusive requests, resell access, upload malware, interfere with availability, reverse engineer secrets, forge recipient events, or circumvent plan and trial limits.",
        ],
      },
      {
        heading: "Enforcement",
        paragraphs: [
          "The operator may rate-limit, restrict, suspend, preserve relevant evidence, request additional verification, or terminate access when risk or misuse is identified. An appeal path should be available where appropriate.",
        ],
      },
    ],
  },
  "data-retention": {
    slug: "data-retention",
    eyebrow: "DATA RETENTION POLICY",
    title: "Keep operational data only as long as it is needed.",
    description: "Locate Now data retention policy structure.",
    summary:
      "Retention must be configured by data category, plan, legal obligation, and customer instruction. Final periods require privacy and records-management review.",
    sections: [
      {
        heading: "Location and request records",
        paragraphs: [
          "Location events receive an expiration based on the company’s entitled retention period. A denormalized latest-location snapshot is removed or minimized with the request under the same lifecycle. Longer history and exports require an eligible paid plan.",
        ],
      },
      {
        heading: "Verification and trial integrity",
        paragraphs: [
          "Verification records are retained only as needed to establish business eligibility, manage appeals, prevent abuse, and satisfy documented obligations. Trial identity claims use keyed hashes and may survive account closure when a lawful fraud-prevention need has been approved.",
        ],
      },
      {
        heading: "Billing, security, and audits",
        paragraphs: [
          "Invoices, payment references, security events, admin actions, and audit records may follow separate statutory, accounting, dispute, and security periods. Raw provider secrets and full tax identifiers are not retention records.",
        ],
      },
      {
        heading: "Deletion and legal hold",
        paragraphs: [
          "Validated deletion requests are applied across active systems and documented backup cycles unless a legal hold, fraud investigation, contract, or law requires limited preservation. Final schedules and backup deletion windows must be published before launch.",
        ],
      },
    ],
  },
  "refund-cancellation": {
    slug: "refund-cancellation",
    eyebrow: "REFUND AND CANCELLATION POLICY",
    title: "Clear subscription changes and payment review.",
    description: "Locate Now refund and cancellation policy structure.",
    summary:
      "This structure must be aligned with live Stripe/Razorpay configuration, local consumer and commercial law, taxes, invoices, and support operations before accepting real payment.",
    sections: [
      {
        heading: "Cancellation",
        paragraphs: [
          "A company administrator may request cancellation through the billing workspace or designated support channel. The checkout and order terms must state whether access continues to the paid period end and how scheduled downgrades are handled.",
        ],
      },
      {
        heading: "Refund review",
        paragraphs: [
          "Refund eligibility may depend on duplicate charge, provider error, legal requirement, service failure, or an approved commercial exception. Usage, taxes, foreign exchange, and non-refundable processor costs must be addressed in final country-specific terms.",
        ],
      },
      {
        heading: "Add-ons and ineligible activation",
        paragraphs: [
          "Add-ons require an eligible active paid base plan and cannot activate on Free Trial or Starter. A payment received after a downgrade, suspension, or eligibility change must be held for manual review or refund rather than silently granting value.",
        ],
      },
      {
        heading: "Provider disputes",
        paragraphs: [
          "Customers should contact support before filing a payment dispute so the operator can reconcile provider references, invoices, credits, and account state. This does not limit any non-waivable legal right.",
        ],
      },
    ],
  },
  "business-verification": {
    slug: "business-verification",
    eyebrow: "BUSINESS VERIFICATION POLICY",
    title: "Access is reserved for reviewed commercial operators.",
    description: "Locate Now business verification policy structure.",
    summary:
      "Verification reduces misuse but is not a government endorsement, safety rating, or guarantee of a company’s conduct.",
    sections: [
      {
        heading: "Eligible businesses",
        paragraphs: [
          "Eligible categories are Motor Carrier, Private Fleet, Truck Repair Company, Trailer Repair Company, Reefer Repair Company, Mobile Roadside Repair, Towing and Recovery, and Fleet Maintenance Provider.",
        ],
      },
      {
        heading: "Carrier evidence",
        paragraphs: [
          "United States carriers generally provide legal name, USDOT number, registration state, business contact and address, representative identity and title, and an authority attestation. MC, MX, or FF numbers may be supplied when applicable; lack of an inapplicable authority is not an automatic rejection.",
        ],
      },
      {
        heading: "Repair and service evidence",
        paragraphs: [
          "Repair, roadside, towing, and maintenance applicants generally provide state registration, registered address, business contact, website or public profile, one supporting document, and representative information. A complete EIN is not requested.",
        ],
      },
      {
        heading: "Review, documents, and appeals",
        paragraphs: [
          "Provider results may be compared with submitted details or routed to manual review. Files must use private storage, signed temporary access, validation, and malware-scanning controls. Applicants may be asked for more information and may appeal rejection or suspension through the designated channel.",
        ],
      },
    ],
  },
  "trial-fair-use": {
    slug: "trial-fair-use",
    eyebrow: "TRIAL FAIR USE POLICY",
    title: "One limited trial for an eligible verified business.",
    description: "Locate Now trial fair use policy structure.",
    summary:
      "The trial is for evaluating the core consent-based workflow, not for avoiding a paid subscription or purchasing separate add-ons.",
    sections: [
      {
        heading: "Eligibility",
        paragraphs: [
          "A trial may be activated only after business verification and a server-side eligibility decision. The standard allowance is 10 request links unless the active catalog records a different approved limit.",
        ],
      },
      {
        heading: "Signals used",
        paragraphs: [
          "Confirmed reuse may be identified through company, verified business or representative phone, USDOT, jurisdictional registration, trusted installation, or an approved company domain combined with another match. A shared IP address is supporting evidence only and does not independently block a trial.",
        ],
      },
      {
        heading: "Device limitation",
        paragraphs: [
          "The web service can recognize a trusted browser installation through secure cookie and recovery binding, but cannot guarantee that two fully reset browser profiles are the same physical phone. Strong business identity signals remain the primary defense.",
        ],
      },
      {
        heading: "Restrictions and appeal",
        paragraphs: [
          "Free Trial is owner-only, excludes every separately purchased add-on, and provides only the listed basic features. A business that believes a reuse decision is incorrect may submit an appeal for manual review.",
        ],
      },
    ],
  },
  "data-processing-addendum": {
    slug: "data-processing-addendum",
    eyebrow: "DATA PROCESSING ADDENDUM",
    title: "A controller–processor structure for customer review.",
    description: "Locate Now data processing addendum structure.",
    summary:
      "This page is a structural placeholder. It is not an executed DPA and must be replaced or completed by qualified counsel with the correct legal entities, schedules, subprocessors, and transfer terms.",
    sections: [
      {
        heading: "Roles and instructions",
        paragraphs: [
          "The customer generally determines why a recipient’s location is requested and acts as controller or business; the Locate Now operator generally processes that customer data under documented instructions. Some security, billing, verification, and fraud-prevention processing may use a separate legal basis.",
        ],
      },
      {
        heading: "Processing details",
        paragraphs: [
          "The final annex should identify subject matter, duration, nature, purposes, data categories, data subjects, retention, customer instructions, and any special-category or sensitive-data restrictions.",
        ],
      },
      {
        heading: "Security, subprocessors, and incidents",
        paragraphs: [
          "The final DPA should describe access control, encryption, secrets, tenant isolation, logging, resilience, vulnerability management, incident notification, audit cooperation, and a maintained subprocessor list with notice and objection procedures.",
        ],
      },
      {
        heading: "Transfers, rights, and deletion",
        paragraphs: [
          "Counsel must select valid international-transfer mechanisms, government-request procedures, rights-assistance terms, return/deletion obligations, backup treatment, liability alignment, and jurisdictional supplements.",
        ],
      },
    ],
  },
  "prohibited-use": {
    slug: "prohibited-use",
    eyebrow: "PROHIBITED USE POLICY",
    title: "Locate Now is not a surveillance product.",
    description: "Locate Now prohibited use policy.",
    summary:
      "Consent, verified business access, and technical controls do not excuse misuse. Customers and users remain responsible for lawful, transparent behavior.",
    sections: [
      {
        heading: "Strictly prohibited",
        paragraphs: [
          "The following uses are incompatible with Locate Now and may result in immediate suspension and preservation of relevant security records.",
        ],
        bullets: prohibitedUses,
      },
      {
        heading: "No emergency or law-enforcement impersonation",
        paragraphs: [
          "Do not present Locate Now as emergency dispatch, a government system, a court order, carrier enforcement, or a law-enforcement demand. Do not create urgency or false authority to induce permission.",
        ],
      },
      {
        heading: "No employment or consumer repurposing",
        paragraphs: [
          "The service may not be used as continuous employee surveillance, family monitoring, dating-partner tracking, asset stalking, or a general consumer locator. Legitimate commercial dispatch must remain tied to a specific, explained operation.",
        ],
      },
      {
        heading: "Reporting concerns",
        paragraphs: [
          "The operator must publish a monitored safety and abuse reporting channel before commercial launch. Reports should be triaged without exposing the reporter or unrelated customer data.",
        ],
      },
    ],
  },
};

export const publicLegalLinks = [
  { href: "/terms", label: "Terms of Service" },
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/legal/location-consent", label: "Location Consent Notice" },
  { href: "/legal/acceptable-use", label: "Acceptable Use Policy" },
  { href: "/legal/data-retention", label: "Data Retention Policy" },
  { href: "/legal/refund-cancellation", label: "Refund and Cancellation" },
  { href: "/legal/business-verification", label: "Business Verification" },
  { href: "/legal/trial-fair-use", label: "Trial Fair Use" },
  { href: "/legal/data-processing-addendum", label: "Data Processing Addendum" },
  { href: "/legal/prohibited-use", label: "Prohibited Use Policy" },
] as const;
