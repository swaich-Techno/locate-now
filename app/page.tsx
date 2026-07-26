import Link from "next/link";
import {
  ArrowRight,
  Building2,
  Check,
  CircleCheck,
  Clock3,
  Globe2,
  Link2,
  LockKeyhole,
  MapPin,
  Navigation2,
  RadioTower,
  Send,
  ShieldCheck,
  Signal,
  Sparkles,
  Users,
} from "lucide-react";
import { Brand } from "@/components/brand";

const operations = [
  {
    name: "Sarah M.",
    detail: "Field team · Unit 24",
    status: "Moving",
    time: "Now",
  },
  {
    name: "Daniel R.",
    detail: "Service call · Unit 07",
    status: "On site",
    time: "1m",
  },
  {
    name: "Priya K.",
    detail: "Delivery · Unit 18",
    status: "Moving",
    time: "2m",
  },
];

const metrics = [
  { value: "No app", label: "browser-based sharing", icon: Users },
  { value: "5 sec", label: "dispatch refresh", icon: Signal },
  { value: "14 days", label: "free trial period", icon: Clock3 },
  { value: "25 links", label: "included in trial", icon: Globe2 },
];

const steps = [
  {
    number: "01",
    title: "Create a secure link",
    body: "Add a name or unit, then generate a private location link in seconds.",
    icon: Link2,
  },
  {
    number: "02",
    title: "Share it anywhere",
    body: "Send the link by text, email, or your team’s existing workflow.",
    icon: Send,
  },
  {
    number: "03",
    title: "See movement live",
    body: "Follow fresh positions, arrival context, and status from one dashboard.",
    icon: RadioTower,
  },
];

const capabilities = [
  "No app download for the person sharing",
  "Permission-based and time-limited sharing",
  "Live operational view for every screen size",
];

export default function HomePage() {
  return (
    <main className="ln-site-shell">
      <header className="ln-nav">
        <div className="ln-container ln-nav-inner">
          <Brand />

          <nav className="ln-nav-links" aria-label="Primary navigation">
            <a href="#product">Product</a>
            <a href="#how-it-works">How it works</a>
            <a href="#pricing">Pricing</a>
            <a href="#security">Security</a>
          </nav>

          <div className="ln-nav-actions">
            <Link className="ln-text-link" href="/login">
              Log in
            </Link>
            <Link className="ln-button ln-button-primary ln-button-small" href="/signup">
              Start free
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
              Live location intelligence
            </div>
            <h1>
              Know where your people are.
              <span> Right now.</span>
            </h1>
            <p className="ln-hero-lede">
              Locate Now gives field teams, dispatchers, and families a clear,
              consent-first view of live location—without another app to install.
            </p>

            <div className="ln-hero-actions">
              <Link className="ln-button ln-button-primary" href="/signup">
                Start your free trial
                <ArrowRight aria-hidden="true" size={18} strokeWidth={2} />
              </Link>
              <a className="ln-button ln-button-secondary" href="#how-it-works">
                See how it works
              </a>
            </div>

            <ul className="ln-inline-trust" aria-label="Trial details">
              <li>
                <CircleCheck aria-hidden="true" size={16} />
                14 days free
              </li>
              <li>
                <CircleCheck aria-hidden="true" size={16} />
                No card required
              </li>
              <li>
                <CircleCheck aria-hidden="true" size={16} />
                Cancel anytime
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
                  <h2>West Coast team</h2>
                </div>
                <span className="ln-live-pill">
                  <span aria-hidden="true" />
                  8 live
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
                      SM
                    </span>
                    <span>
                      <strong>Sarah M.</strong>
                      <small>Updated just now</small>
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
            Built for teams that cannot lose the signal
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

      <section className="ln-section" id="how-it-works">
        <div className="ln-container">
          <div className="ln-section-heading">
            <div>
              <p className="ln-section-label">Simple by design</p>
              <h2>From request to live location in three steps.</h2>
            </div>
            <p>
              No installation, training session, or complicated setup. Locate Now
              works in the browser your team already uses.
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

      <section className="ln-section" id="pricing">
        <div className="ln-container ln-pricing-card">
          <div className="ln-pricing-icon" aria-hidden="true">
            <Building2 size={28} strokeWidth={1.7} />
          </div>
          <div className="ln-pricing-copy">
            <p className="ln-section-label">Pricing that grows with you</p>
            <h2>Start small. Stay ready for what is next.</h2>
            <p>
              Try every essential location feature free for 14 days, then choose
              the plan that matches your team.
            </p>
          </div>
          <div className="ln-pricing-actions">
            <span>
              <Sparkles aria-hidden="true" size={16} />
              Free trial, no card
            </span>
            <Link className="ln-button ln-button-primary" href="/signup">
              Explore Locate Now
              <ArrowRight aria-hidden="true" size={18} />
            </Link>
          </div>
        </div>
      </section>

      <section className="ln-final-cta">
        <div className="ln-container">
          <div>
            <p className="ln-section-label">Move with clarity</p>
            <h2>Give every live operation one clear view.</h2>
          </div>
          <Link className="ln-button ln-button-light" href="/signup">
            Start tracking smarter
            <ArrowRight aria-hidden="true" size={18} />
          </Link>
        </div>
      </section>

      <footer className="ln-footer">
        <div className="ln-container ln-footer-inner">
          <Brand />
          <p>Consent-first live location for teams that move.</p>
          <nav aria-label="Footer navigation">
            <Link href="/login">Log in</Link>
            <a href="#security">Security</a>
            <a href="#pricing">Pricing</a>
          </nav>
          <small>© {new Date().getFullYear()} Locate Now</small>
        </div>
      </footer>
    </main>
  );
}
