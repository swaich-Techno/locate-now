import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  Check,
  CircleCheck,
  Clock3,
  FileCheck2,
  Globe2,
  Headphones,
  Link2,
  LockKeyhole,
  MapPin,
  Navigation2,
  RadioTower,
  Route,
  Send,
  ShieldCheck,
  Smartphone,
  Truck,
  Users,
  Wrench,
} from "lucide-react";
import { Brand } from "@/components/brand";

const operations = [
  {
    name: "Unit 184",
    detail: "Breakdown · I-10 Exit 125",
    status: "Live",
    time: "Now",
  },
  {
    name: "Trailer 52",
    detail: "Mobile repair · WO-24819",
    status: "Delayed",
    time: "48s",
  },
  {
    name: "Truck 318",
    detail: "Heavy-duty tow · Job 771",
    status: "Pending",
    time: "3m",
  },
];

const metrics = [
  { value: "No driver app", label: "works in the browser", icon: Smartphone },
  { value: "No driver account", label: "open the secure link", icon: Users },
  { value: "No GPS hardware", label: "uses phone location", icon: RadioTower },
  { value: "Permission based", label: "the driver chooses", icon: ShieldCheck },
  { value: "Temporary sessions", label: "expiring and revocable", icon: Clock3 },
];

const steps = [
  {
    number: "01",
    title: "Dispatch creates a request",
    body: "Add the job, unit, reason, and duration. Locate Now issues a private, expiring link.",
    icon: Link2,
  },
  {
    number: "02",
    title: "The driver chooses to share",
    body: "The recipient sees the verified business and purpose, then explicitly grants browser location permission.",
    icon: Send,
  },
  {
    number: "03",
    title: "Dispatch sees a live position",
    body: "Follow freshness, accuracy, coordinates, and service-call status from one operational workspace.",
    icon: RadioTower,
  },
];

const capabilities = [
  "Recipient permission is required before any location is collected",
  "Secure links expire and can be invalidated only by authorized senders",
  "The recipient can stop this device at any time without closing the service call",
];

const businessUseCases = [
  {
    title: "Mobile Truck Repair",
    body: "Pinpoint a disabled truck or trailer before the technician rolls.",
    details: ["Unit and work-order context", "Copy-ready coordinates", "Freshness and accuracy"],
    icon: Wrench,
  },
  {
    title: "Roadside Assistance",
    body: "Turn a vague exit or landmark into a consented GPS location.",
    details: ["No driver installation", "One-time or live sharing", "Fast map handoff"],
    icon: Headphones,
  },
  {
    title: "Heavy-Duty Towing",
    body: "Give recovery teams an exact last-known point with honest status.",
    details: ["Large live indicators", "Accuracy shown in meters", "Expired links stop working"],
    icon: Truck,
  },
  {
    title: "Fleet Dispatch",
    body: "Request temporary location from drivers and subcontractors on demand.",
    details: ["Workspace-scoped requests", "Dispatcher attribution", "Short retained history"],
    icon: Route,
  },
];

const roadsideWorkflow = [
  { label: "Driver calls", detail: "“Truck broke down near I-10 Exit 125.”" },
  { label: "Create", detail: "Dispatcher creates a Locate Now request." },
  { label: "Send", detail: "Dispatcher shares the secure link." },
  { label: "Consent", detail: "Driver taps “Share My Location.”" },
  { label: "Locate", detail: "Dispatch sees the map, coordinates, accuracy, and freshness." },
  { label: "Handoff", detail: "Dispatcher copies the location to the technician." },
];

const pricingPlans = [
  { name: "Trial", price: "$0", detail: "20 requests · 14 days" },
  { name: "Solo", price: "$9/month", detail: "100 requests" },
  { name: "Dispatch", price: "$29/month", detail: "500 requests · 5 team members", featured: true },
  { name: "Operations", price: "$59/month", detail: "2,000 requests · 15 team members" },
  { name: "Pay As You Go", price: "$0.25/request", detail: "Use only what you need" },
  { name: "Enterprise", price: "Contact us", detail: "Custom volume and support" },
];

const faqs = [
  {
    question: "Does a driver need to install an app?",
    answer:
      "No. The recipient opens a secure link in a supported mobile browser and decides whether to share once or continuously while the page remains active.",
  },
  {
    question: "Can Locate Now track someone without consent?",
    answer:
      "No. Browser location is requested only after the recipient presses a clear sharing button. Covert tracking, personal surveillance, and deceptive link sharing are prohibited.",
  },
  {
    question: "Will tracking continue after the phone locks?",
    answer:
      "Mobile operating systems may pause a browser when its tab is backgrounded or the screen locks. The page shows connection and freshness status; dependable background tracking would require a future native application.",
  },
  {
    question: "Who can register?",
    answer:
      "Only verified trucking, fleet, roadside, towing, recovery, and commercial truck-repair businesses. Accounts remain restricted until business review is complete.",
  },
  {
    question: "How does the free trial work?",
    answer:
      "An eligible verified business can use one limited trial, with 10 request links. Trial reuse checks business identity and a trusted browser installation. Add-ons are unavailable on Free Trial and Starter.",
  },
];

export default function HomePage() {
  return (
    <main className="ln-site-shell">
      <header className="ln-nav">
        <div className="ln-container ln-nav-inner">
          <Brand />

          <nav className="ln-nav-links" aria-label="Primary navigation">
            <a href="#use-cases">Use cases</a>
            <a href="#how-it-works">How it works</a>
            <a href="#pricing">Pricing</a>
            <a href="#security">Security</a>
          </nav>

          <div className="ln-nav-actions">
            <Link className="ln-text-link" href="/login">
              Log in
            </Link>
            <Link className="ln-button ln-button-primary ln-button-small" href="/demo">
              Send a test link
              <ArrowRight aria-hidden="true" size={16} strokeWidth={2} />
            </Link>
          </div>
        </div>
      </header>

      <section className="ln-hero" id="product">
        <div className="ln-container ln-hero-grid">
          <div className="ln-hero-copy">
            <div className="ln-kicker">
              <span className="ln-live-dot" aria-hidden="true" />
              On-demand location for commercial operations
            </div>
            <h1>
              Exact driver location.
              <span> One link.</span>
            </h1>
            <p className="ln-hero-lede">
              Send a secure location request to any driver, customer, or
              technician. They tap the link, approve location access, and
              dispatch sees where they are—without installing an app.
            </p>

            <div className="ln-hero-actions">
              <Link className="ln-button ln-button-primary" href="/demo">
                Send a test link
                <ArrowRight aria-hidden="true" size={18} strokeWidth={2} />
              </Link>
              <a className="ln-button ln-button-secondary" href="#how-it-works">
                See how it works
              </a>
            </div>

            <ul className="ln-inline-trust" aria-label="Trial details">
              <li>
                <BadgeCheck aria-hidden="true" size={16} />
                No driver account
              </li>
              <li>
                <CircleCheck aria-hidden="true" size={16} />
                No GPS hardware
              </li>
              <li>
                <ShieldCheck aria-hidden="true" size={16} />
                Temporary secure sessions
              </li>
            </ul>
          </div>

          <div
            className="ln-product-preview"
            aria-label="Preview of the Locate Now live operations dashboard"
          >
            <div className="ln-preview-toolbar">
              <div>
                <span className="ln-window-control" aria-hidden="true" />
                <span className="ln-window-control" aria-hidden="true" />
                <span className="ln-window-control" aria-hidden="true" />
              </div>
              <span className="ln-preview-secure">
                <LockKeyhole aria-hidden="true" size={13} />
                Secure workspace
              </span>
            </div>

            <div className="ln-preview-content">
              <div className="ln-preview-heading">
                <div>
                  <p>Live operations</p>
                  <h2>Driver location requests</h2>
                </div>
                <span className="ln-live-pill">
                  <span aria-hidden="true" />
                  3 active
                </span>
              </div>

              <div className="ln-preview-layout">
                <div className="ln-preview-list">
                  {operations.map((operation, index) => (
                    <div
                      className={`ln-operation-row${index === 0 ? " is-active" : ""}`}
                      key={operation.name}
                    >
                      <span className="ln-avatar" aria-hidden="true">
                        {operation.name
                          .split(" ")
                          .map((part) => part[0])
                          .join("")}
                      </span>
                      <span className="ln-operation-person">
                        <strong>{operation.name}</strong>
                        <small>{operation.detail}</small>
                      </span>
                      <span className="ln-operation-meta">
                        <strong>{operation.status}</strong>
                        <small>{operation.time}</small>
                      </span>
                    </div>
                  ))}
                </div>

                <div className="ln-mini-map">
                  <div className="ln-map-road ln-map-road-one" aria-hidden="true" />
                  <div className="ln-map-road ln-map-road-two" aria-hidden="true" />
                  <div className="ln-map-road ln-map-road-three" aria-hidden="true" />
                  <span className="ln-map-zone" aria-hidden="true" />
                  <span className="ln-map-pin ln-map-pin-one" aria-hidden="true">
                    <MapPin size={18} fill="currentColor" />
                  </span>
                  <span className="ln-map-pin ln-map-pin-two" aria-hidden="true">
                    <Navigation2 size={15} fill="currentColor" />
                  </span>
                  <div className="ln-map-card">
                    <span className="ln-avatar" aria-hidden="true">
                      U7
                    </span>
                    <span>
                      <strong>Unit 184</strong>
                      <small>Last updated 8 seconds ago</small>
                    </span>
                    <Navigation2 aria-hidden="true" size={16} />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="ln-trust-band" aria-labelledby="trust-title">
        <div className="ln-container">
          <p className="ln-section-label" id="trust-title">
            Built for commercial operations where arrival context matters
          </p>
          <div className="ln-metric-grid">
            {metrics.map(({ value, label, icon: Icon }) => (
              <div className="ln-metric" key={label}>
                <Icon aria-hidden="true" size={19} strokeWidth={1.8} />
                <span>
                  <strong>{value}</strong>
                  <small>{label}</small>
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="ln-section ln-roadside-section" aria-labelledby="roadside-title">
        <div className="ln-container ln-roadside-grid">
          <div>
            <p className="ln-section-label">Roadside example</p>
            <h2 id="roadside-title">From “near the exit” to an exact service point.</h2>
            <p>
              One short, permission-based workflow gives dispatch the details a
              mobile technician or towing operator needs to find the right unit.
            </p>
          </div>
          <ol className="ln-roadside-flow">
            {roadsideWorkflow.map((item, index) => (
              <li key={item.label}>
                <span>{String(index + 1).padStart(2, "0")}</span>
                <div>
                  <strong>{item.label}</strong>
                  <p>{item.detail}</p>
                </div>
                {index < roadsideWorkflow.length - 1 ? (
                  <ArrowRight aria-hidden="true" size={18} />
                ) : (
                  <CircleCheck aria-hidden="true" size={18} />
                )}
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="ln-section" id="how-it-works">
        <div className="ln-container">
          <div className="ln-section-heading">
            <div>
              <p className="ln-section-label">Simple by design</p>
              <h2>From request to live location in three steps.</h2>
            </div>
            <p>
              No driver installation or complicated setup. The verified sender
              explains the request, and the recipient remains in control.
            </p>
          </div>

          <ol className="ln-steps">
            {steps.map(({ number, title, body, icon: Icon }) => (
              <li key={number}>
                <div className="ln-step-topline">
                  <span className="ln-icon-tile">
                    <Icon aria-hidden="true" size={21} strokeWidth={1.8} />
                  </span>
                  <span className="ln-step-number">{number}</span>
                </div>
                <h3>{title}</h3>
                <p>{body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="ln-section ln-use-case-section" id="use-cases">
        <div className="ln-container">
          <div className="ln-section-heading">
            <div>
              <p className="ln-section-label">Commercial operations only</p>
              <h2>Purpose-built for trucking and roadside service.</h2>
            </div>
            <p>
              Locate Now is not a personal tracker. Access is limited to
              reviewed businesses with a legitimate dispatch or service need.
            </p>
          </div>

          <div className="ln-use-case-grid">
            {businessUseCases.map(({ title, body, details, icon: Icon }) => (
              <article className="ln-use-case-card" key={title}>
                <span className="ln-icon-tile" aria-hidden="true">
                  <Icon size={22} strokeWidth={1.8} />
                </span>
                <p className="ln-section-label">{title}</p>
                <h3>{body}</h3>
                <ul>
                  {details.map((item) => (
                    <li key={item}>
                      <Check aria-hidden="true" size={16} />
                      {item}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="ln-section ln-driver-section">
        <div className="ln-container ln-driver-grid">
          <div className="ln-driver-copy">
            <p className="ln-section-label">Driver consent experience</p>
            <h2>The recipient sees who is asking—and why.</h2>
            <p>
              Before the browser asks for GPS permission, the driver sees the
              verified business, job or unit context, duration, expiration, and
              a plain-language privacy notice.
            </p>
            <ul>
              <li>
                <BadgeCheck aria-hidden="true" size={18} />
                Verified company identity
              </li>
              <li>
                <Clock3 aria-hidden="true" size={18} />
                Clear duration and expiration
              </li>
              <li>
                <Globe2 aria-hidden="true" size={18} />
                English, Spanish, Hindi, Punjabi, and French guidance
              </li>
              <li>
                <ShieldCheck aria-hidden="true" size={18} />
                Stop this device at any time; only dispatch closes the request
              </li>
            </ul>
          </div>

          <div className="ln-consent-preview" aria-label="Driver consent screen preview">
            <div className="ln-consent-company">
              <span aria-hidden="true">
                <Truck size={22} />
              </span>
              <span>
                <small>Verified requester</small>
                <strong>Northline Fleet Service</strong>
              </span>
              <BadgeCheck aria-hidden="true" size={19} />
            </div>
            <div className="ln-consent-context">
              <span>Roadside repair · Job 2048</span>
              <h3>Share your location with dispatch?</h3>
              <p>
                Your position helps the technician find Unit 184. Sharing ends
                when you stop this device, the sender closes the request, or the
                link expires.
              </p>
            </div>
            <button className="ln-button ln-button-primary" type="button">
              <MapPin aria-hidden="true" size={18} />
              Share My Location
            </button>
            <small className="ln-consent-note">
              GPS is not requested until this button is pressed.
            </small>
          </div>
        </div>
      </section>

      <section className="ln-section ln-security-section" id="security">
        <div className="ln-container ln-security-grid">
          <div className="ln-security-visual" aria-hidden="true">
            <div className="ln-security-rings">
              <span />
              <span />
              <span>
                <ShieldCheck size={38} strokeWidth={1.6} />
              </span>
            </div>
            <div className="ln-security-caption">
              <span className="ln-live-dot" />
              Location shared with your workspace only
            </div>
          </div>
          <div className="ln-security-copy">
            <p className="ln-section-label">Consent comes first</p>
            <h2>Live when you need it. Private by default.</h2>
            <p>
              Every location request is explicit, secure, and easy to understand.
              People stay in control of when their location is shared.
            </p>
            <ul>
              {capabilities.map((capability) => (
                <li key={capability}>
                  <Check aria-hidden="true" size={17} />
                  {capability}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="ln-section ln-verification-section">
        <div className="ln-container">
          <div className="ln-section-heading">
            <div>
              <p className="ln-section-label">Business verification</p>
              <h2>Operational access starts after review.</h2>
            </div>
            <p>
              New accounts can secure their login and complete an application,
              but cannot create tracking links, invite users, export data, or
              activate billing until the business is verified.
            </p>
          </div>
          <div className="ln-verification-grid">
            <article>
              <span>1</span>
              <FileCheck2 aria-hidden="true" size={22} />
              <h3>Submit business details</h3>
              <p>Provide carrier or repair registration and an authorized representative.</p>
            </article>
            <article>
              <span>2</span>
              <BadgeCheck aria-hidden="true" size={22} />
              <h3>Complete review</h3>
              <p>Registration, business contact, address, and supporting evidence are compared.</p>
            </article>
            <article>
              <span>3</span>
              <Route aria-hidden="true" size={22} />
              <h3>Activate the workspace</h3>
              <p>An eligible business can activate one limited trial and begin consent-based requests.</p>
            </article>
          </div>
        </div>
      </section>

      <section className="ln-section" id="pricing">
        <div className="ln-container">
          <div className="ln-section-heading">
            <div>
              <p className="ln-section-label">Simple published pricing</p>
              <h2>Start small. Pay only when the workflow proves itself.</h2>
            </div>
            <p>
              Pricing is informational during the MVP. No paid messaging,
              mapping, AI, or driver application is required.
            </p>
          </div>
          <div className="ln-plan-grid">
            {pricingPlans.map((plan) => (
              <article className={plan.featured ? "is-featured" : undefined} key={plan.name}>
                <p className="ln-section-label">{plan.name}</p>
                <strong>{plan.price}</strong>
                <p className="ln-plan-detail">{plan.detail}</p>
                <ul>
                  <li><Check size={16} /> Secure request links</li>
                  <li><Check size={16} /> Live freshness and accuracy</li>
                  <li><Check size={16} /> Copy-ready map handoff</li>
                </ul>
                {plan.featured ? (
                  <Link className="ln-button ln-button-primary" href="/signup">
                    Start with Dispatch
                    <ArrowRight aria-hidden="true" size={18} />
                  </Link>
                ) : null}
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="ln-section ln-limitations-section">
        <div className="ln-container ln-limitations-grid">
          <div>
            <p className="ln-section-label">Know the operating limits</p>
            <h2>Clear expectations before the first request.</h2>
          </div>
          <ul>
            <li>
              <AlertTriangle aria-hidden="true" size={19} />
              Browser tracking is foreground-first and may pause when the phone
              locks or the tab is backgrounded.
            </li>
            <li>
              <Users aria-hidden="true" size={19} />
              The free trial is limited to one verified business and trusted
              browser installation, even when another email is used.
            </li>
            <li>
              <LockKeyhole aria-hidden="true" size={19} />
              Add-ons cannot be purchased or activated on Free Trial or Starter.
            </li>
          </ul>
        </div>
      </section>

      <section className="ln-section ln-faq-section" id="faq">
        <div className="ln-container ln-faq-grid">
          <div>
            <p className="ln-section-label">Frequently asked questions</p>
            <h2>Consent, verification, and tracking—explained.</h2>
          </div>
          <div className="ln-faq-list">
            {faqs.map((faq) => (
              <details key={faq.question}>
                <summary>{faq.question}</summary>
                <p>{faq.answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="ln-section ln-support-section">
        <div className="ln-container ln-support-card">
          <span className="ln-icon-tile" aria-hidden="true">
            <Headphones size={23} />
          </span>
          <div>
            <p className="ln-section-label">Support and verification help</p>
            <h2>Have a legitimate operation that needs review?</h2>
            <p>
              Sign in to contact support, check verification status, or appeal a
              trial decision. Never send sensitive documents through an
              unapproved public channel.
            </p>
          </div>
          <Link className="ln-button ln-button-secondary" href="/login">
            Open support
          </Link>
        </div>
      </section>

      <section className="ln-final-cta">
        <div className="ln-container">
          <div>
            <p className="ln-section-label">Dispatch with consent</p>
            <h2>Need a driver’s exact location? Send one secure link.</h2>
          </div>
          <Link className="ln-button ln-button-light" href="/demo">
            Send a test link
            <ArrowRight aria-hidden="true" size={18} />
          </Link>
        </div>
      </section>

      <footer className="ln-footer">
        <div className="ln-container ln-footer-inner">
          <Brand />
          <p>Consent-based location requests for verified trucking operations.</p>
          <nav aria-label="Footer navigation">
            <Link href="/login">Log in</Link>
            <Link href="/terms">Terms</Link>
            <Link href="/privacy">Privacy</Link>
            <Link href="/legal/location-consent">Consent</Link>
            <Link href="/legal/acceptable-use">Acceptable use</Link>
          </nav>
          <small>© {new Date().getFullYear()} Locate Now</small>
        </div>
      </footer>
    </main>
  );
}
