# Business verification

Status: current implementation and operating policy
Last reviewed: 2026-07-29

## Purpose

Locate Now grants operational access only to legitimate commercial businesses
in trucking, fleet operations, roadside service, towing, recovery, and
commercial truck repair. Creating an account creates a verification
application; it does not approve the business, activate billing, or start a
trial.

The verification workflow is a risk-control and product-eligibility process. It
is not legal, insurance, licensing, or motor-carrier authority advice.

## Supported categories

Registration accepts only:

- Motor Carrier
- Private Fleet
- Truck Repair Company
- Trailer Repair Company
- Reefer Repair Company
- Mobile Roadside Repair
- Towing and Recovery
- Fleet Maintenance Provider

Unsupported or general-consumer categories are rejected by the server schema.
The product must not be used for family tracking, dating, personal
surveillance, covert monitoring, or tracking without recipient consent.

## Registration requirements

Every company provides:

- legal business name and optional DBA;
- one supported business category;
- business email and international-format business phone;
- registered address, city, state/province, postal code, and country;
- authorized representative name, job title, and international-format phone;
- explicit authority confirmation;
- Terms and Privacy acceptance;
- owner name, email, password, time zone, and limited device signals.

The current password policy requires 12 to 128 characters with uppercase,
lowercase, and numeric characters.

Registration creates an unverified password account and sends a single-use
work-email link when Resend is configured. The company can inspect and edit its
Draft, but submission is rejected until the owner's `emailVerifiedAt` value is
set. An OIDC claim satisfies this requirement only when the provider marks the
same email verified.

### US motor carriers and private fleets

The registration route requires a USDOT number for a US Motor Carrier or
Private Fleet. MC, MX, and FF numbers are optional and validated when supplied.

Current normalization:

- USDOT removes an optional `USDOT` prefix, spaces, hyphens, periods, and
  commas, then requires 1 to 12 digits.
- Docket numbers remove punctuation and require `MC`, `MX`, or `FF` followed by
  1 to 12 digits.
- State/province values are Unicode-normalized, trimmed, uppercased, and
  whitespace-collapsed.
- Display values and normalized match values are stored separately.

The provider model does not reject a carrier solely because an
operating-authority field is not applicable. A production provider adapter
must preserve that policy.

### Repair, roadside, towing, and maintenance businesses

Non-carrier categories currently require:

- a state business-registration number;
- registration state/province;
- business phone and email;
- registered address;
- either a business website or a public business profile;
- authorized representative details and authority confirmation.

The draft screen can also accept:

- repair-facility license;
- towing license;
- tax-registration type;
- only the final four tax-registration digits;
- an applicant response requested by the reviewer.

A complete EIN is not requested or stored by this workflow.

Repair, roadside, towing, and maintenance submissions require at least one
supporting document with scan status `CLEAN`. The company can attach up to the
configured limit while the application is Draft, including after a
request-more-information transition returns it to Draft. The dedicated
categories are business registration, repair-facility license, towing license,
commercial insurance, and other business license. W-9 is not a dedicated
category; do not solicit it until its tax-data handling is separately reviewed.

## Status lifecycle

| Status | Meaning | Current transition |
| --- | --- | --- |
| `DRAFT` | The company can edit allowed supporting fields. | Created at registration or returned by **Request more information**. |
| `SUBMITTED` | Submission was accepted for provider evaluation. | Temporary state during submission. |
| `AUTOMATIC_REVIEW` | Reserved for an asynchronous provider workflow. | Defined in the model; not produced by the current adapters. |
| `MANUAL_REVIEW` | A platform administrator must decide the application. | Manual provider fallback, provider failure, or applicant appeal. |
| `VERIFIED` | Operational access and eligible trial/paid activation are allowed. | Platform approval or a future approved provider result. |
| `REJECTED` | Application was denied with a reason. | Platform rejection or future provider result. |
| `SUSPENDED` | Previously verified access is suspended. | Platform suspension of a verified record. |
| `EXPIRED` | Reserved for verification renewal policy. | Defined in the model; no automatic expiry job is currently implemented. |

Valid administrator actions are deliberately narrow:

- **Approve** from Submitted, Automatic Review, Manual Review, or Rejected.
- **Reject** from Submitted, Automatic Review, or Manual Review.
- **Request more information** from Submitted, Automatic Review, or Manual
  Review; this returns the record to Draft.
- **Suspend** only from Verified.
- **Save notes** without changing status.

An applicant can appeal only Rejected or Suspended. An appeal records the
reason and time and returns the record to Manual Review.

## Submission checks and duplicate handling

Before provider evaluation, the service:

1. confirms the representative authority flag;
2. enforces a normalized USDOT for US carriers/fleets;
3. enforces a normalized state registration and website/public profile for
   non-carrier categories;
4. searches other submitted, reviewing, verified, or suspended records for a
   matching USDOT or state registration;
5. searches verified or suspended records for a matching normalized business
   phone.

Conflicts return a non-destructive `409` response and direct the applicant to
support. Duplicate matching is not an automatic finding of fraud; an operator
must handle legitimate ownership changes and duplicate-record disputes.

Business domains are derived from business email and/or website. Consumer
mailbox domains such as Gmail, Outlook, Yahoo, iCloud, and Proton are not
treated as company-domain proof.

## Provider boundary

The code defines:

```ts
interface BusinessVerificationProvider {
  verify(
    input: BusinessVerificationInput
  ): Promise<BusinessVerificationResult>;
}
```

`ManualBusinessVerificationProvider` always returns Manual Review.

`FmcsaBusinessVerificationProvider` is a fail-safe boundary, not a completed
FMCSA integration. Even when `FMCSA_VERIFICATION_API_URL` and
`FMCSA_VERIFICATION_API_KEY` are present, it currently returns Manual Review
with an explanation that the approved response adapter is not configured. It
does not scrape public FMCSA pages.

Before enabling automatic verification, implement and test an approved
server-side adapter that:

- authenticates to a contracted data source;
- applies strict timeouts, response-size limits, and schema validation;
- compares legal name, DBA, USDOT status, physical/mailing state, business
  type, operating status, and related docket numbers;
- distinguishes mismatch from provider outage;
- stores a minimal provider reference and reviewed result;
- never logs credentials or unnecessary provider payloads;
- falls back to Manual Review on uncertainty.

## Company access policy

Before Verified, a company may use:

- verification onboarding and status;
- account settings;
- security settings and 2FA;
- help/support surfaces;
- logout and linked sign-in management.

The server blocks unverified or suspended verification records from:

- trial activation;
- tracking-request creation/listing and sender lifecycle;
- team invitations and branch changes;
- data export;
- company billing and add-ons;
- other operational APIs that use the verified-company guard.

The guard checks both the company account and the verification record. A
company-level `SUSPENDED` status also blocks all authenticated company routes.
Every public token `GET`, location `POST`, and recipient-action `PATCH` resolves
the current sender state again. A real link therefore fails closed when the
company is inactive or its verification is no longer `VERIFIED`. Platform test
links are isolated and explicitly exempt from business verification.

## Company workflow

1. Register at `/signup`.
2. Verify the owner's work email through the single-use link. Use
   `/verify-email` to request a replacement if necessary.
3. Review the Draft at `/dashboard/verification`.
4. Add available public/licensing evidence and submit.
5. Wait in Manual Review unless an approved automatic provider is implemented.
6. If more information is requested, edit the returned Draft and resubmit.
7. If rejected or suspended, provide a substantive appeal of at least 20
   characters.
8. After Verified, activate an eligible free trial from the verification page
   or choose a paid base plan.

Only a company administrator can mutate the application or activate a trial.

## Platform-administrator workflow

1. Sign in as `SUPER_ADMIN`.
2. Open `/admin/verifications`.
3. Filter by status or search legal name, DBA, email, phone, USDOT, or
   registration number.
4. Open the application and review the identity, submitted public evidence,
   provider result, risk score, correspondence, private-document summary, and
   audit history.
5. Record internal notes. Do not paste secrets, full tax IDs, or unnecessary
   personal data.
6. Approve, reject, request more information, or suspend. Rejection,
   information requests, and suspension require a clear reason.
7. Confirm that the audit event was written.

The queue uses page/limit pagination. Detail responses return only safe
document summaries such as opaque document ID, category, MIME type, byte size,
scan status, and upload time. They do not return object keys, scanner-reference
hashes, or encrypted metadata.

## Audit events

The workflow records events for registration, draft updates, submission,
provider/manual-review outcome, applicant appeal, internal-note changes, and
administrator decisions. Events include actor, company, request IP/user agent
where available, previous status, next status, and minimal action metadata.

Audit history must be access-controlled and retained under an approved policy.
It is append-oriented but MongoDB application credentials can still modify the
collection; an external immutable audit sink is a recommended production
control.

## Private documents

`POST /api/verification/documents` accepts exactly one multipart `file` and one
allowlisted `documentType` from a work-email-verified company administrator. It
requires a valid `Content-Length`, limits the multipart envelope, holds one
bounded file in memory, and permits only PDF, JPEG, or PNG when filename
extension, declared MIME type, and magic bytes agree. Defaults are 5 MiB and
five files; hard configuration limits are 10 MiB and ten files. Upload is
process-limited to 15 per user/hour.

The server then:

1. computes SHA-256 over the bytes;
2. sends the raw body to the private HTTPS scanner with content hash/MIME
   headers and a Bearer token;
3. fails closed on timeout, non-2xx, invalid response, or any status other than
   exact `CLEAN`/`INFECTED`;
4. never stores an infected or unscanned file;
5. creates random, filename-free document/object identifiers;
6. SigV4-signs a server-side PUT to the private path-style S3-compatible bucket;
7. stores only the opaque object key and minimal clean-scan metadata in the
   verification record;
8. writes an audit event, removing the record/object if that audit cannot be
   attached safely.

Company administrators can delete a Draft document through
`DELETE /api/verification/documents/:documentId`. Only `SUPER_ADMIN` can stream
a clean document through
`GET /api/admin/verifications/:verificationId/documents/:documentId`. That
response is an audited, no-store, `nosniff`, frame-denied, sandboxed attachment;
the browser never receives an object-storage URL or credential. The
administrator verification screen exposes secure document links for manual
review.

Before approving a company, a Super Admin must record explicit manual evidence
attestation in `/admin/verifications`: evidence review source, document
categories reviewed, optional email thread reference, and confirmation that
required business documents received through the approved verification email
channel were reviewed. Email delivery of the review packet alone does not
satisfy approval.

Raw content is never stored in MongoDB. Object keys and scan-reference hashes
are excluded from normal queries, filenames are not persisted, and scanner
references are hashed. The reserved `encryptedMetadata` field remains null
because the current flow minimizes metadata instead of storing it; any future
sensitive metadata must be encrypted with a separately documented key design.
Bucket-side encryption at rest, public-access denial, access logging, and
retention controls remain deployment responsibilities.

The S3 adapter currently supports long-lived access-key/secret credentials
only—no session token. Prefer a dedicated prefix-scoped credential permitting
only Get/Put/Delete, rotate it, and do not use a broad account key.

Storage, MongoDB, scanner, and audit systems cannot share one transaction. The
service performs compensating cleanup, but a cross-system outage can still
leave a private orphan or a record whose object was deleted during a conflict.
Operators need orphan reconciliation, retention/deletion jobs, legal-hold and
incident procedures, plus an audited migration for legacy document rows that
lack the new opaque ID/MIME/scan metadata.

## Operating checklist

- Staff the Manual Review queue before allowing public registration.
- Define review evidence and escalation standards by country and category.
- Separate support staff from final approvers where practical.
- Review duplicate-business disputes and ownership changes manually.
- Verify that rejected/suspended companies cannot reach every operational API.
- End or invalidate open requests when a business is suspended.
- Review private-document and tax-data retention with qualified counsel.
- Test every provider outage path before enabling automatic decisions.
- Never represent a Locate Now approval as government operating authority.
