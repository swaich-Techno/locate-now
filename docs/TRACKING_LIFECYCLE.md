# Tracking lifecycle

Status: current sender/recipient contract
Last reviewed: 2026-07-29

## Non-negotiable ownership rule

Only the authenticated request creator or a company administrator in the same
tenant may:

- end a request;
- complete a service call;
- expire or cancel a request;
- archive a terminal request;
- regenerate its secure link.

The recipient never receives an **End request**, **Delete request**,
**Complete job**, or **Expire request** action.

The recipient always retains **Stop sharing from this device**. That action
revokes location consent on the current browser, but it does not close the
sender's service request.

## Request states

| State | Meaning | Producer |
| --- | --- | --- |
| `DRAFT` | Legacy/reserved open request before issue. Normal creation starts at Created. | Server/admin compatibility. |
| `CREATED` | Initial secure link has been created and is ready to send. | Sender creation. |
| `MESSAGE_SENT` | The sender used a share/copy/QR action that recorded delivery intent. | Sender. |
| `LINK_OPENED` | The current recipient link was opened. | Recipient GET, with audit transaction. |
| `WAITING_FOR_PERMISSION` | Recipient explicitly selected a sharing action and the browser prompt is pending. | Recipient. |
| `ACTIVE` | At least one accepted location has been received. | Recipient location delivery. |
| `LOCATION_STALE` | Last accepted location is older than the configured stale threshold. | Sender-list refresh or scheduled maintenance. |
| `RECIPIENT_STOPPED` | Recipient stopped transmission on a device; the request remains open. | Recipient. |
| `RECIPIENT_OFFLINE` | Last accepted location is older than the configured offline threshold. This is an inferred server state, not proof of device/network condition. | Sender-list refresh or scheduled maintenance. |
| `ENDED_BY_SENDER` | Sender or company admin permanently closed location collection. | Authorized sender side. |
| `COMPLETED` | Sender marked the service call complete. | Authorized sender side. |
| `CANCELLED` | Sender cancelled the request. | Authorized sender side. |
| `EXPIRED` | Scheduled expiry passed or sender expired it early. | Server resolution/maintenance or sender. |
| `LINK_REPLACED` | The request has a newly rotated link that has not opened yet. An obsolete token independently receives the terminal `LINK_REPLACED` error. | Sender regeneration. |
| `ARCHIVED` | A terminal request was archived. | Authorized sender side. |

Open delivery states are Draft, Created, Message Sent, Link Opened, Waiting for
Permission, Active, Location Stale, and Recipient Offline. Recipient Stopped is
also open for restart and sender management, but it cannot accept a location
until the recipient restarts.

## Sender transitions

`PATCH /api/requests/:id` accepts a server-enumerated action:

| Action | Allowed from | Result |
| --- | --- | --- |
| `MARK_SENT` | Created or Message Sent | Message Sent |
| `END` | Any open state, including Recipient Stopped | Ended by Sender |
| `COMPLETE` | Any open state, including Recipient Stopped | Completed |
| `CANCEL` | Any open state, including Recipient Stopped | Cancelled |
| `EXPIRE` | Any open state, including Recipient Stopped | Expired and `expiresAt` becomes the action time |
| `ARCHIVE` | Ended by Sender, Completed, Cancelled, or Expired | Archived |

Authorization is checked twice:

- the request must be filtered by the session-derived `companyId`; and
- the actor must be its creator or a `COMPANY_ADMIN`.

The transition, audit event, and applicable in-app notification share a MongoDB
transaction. Duplicate idempotent target actions return safely; invalid state
changes return `409`. External email/provider delivery is kept outside the
transaction.

Ending, completing, cancelling, expiring, or archiving makes the bearer token
unusable because the public route rejects the request status. The token hashes
remain as security/audit state rather than being made recoverable.

The dashboard asks for confirmation before end/archive and polls every fifteen
seconds for updates. This is polling, not a push/WebSocket guarantee.

## Recipient consent flow

### Link open

Opening a valid current link:

1. hashes and resolves the bearer token;
2. verifies the request is open and not expired;
3. verifies the company and business verification remain available;
4. changes Created or Message Sent to Link Opened in a transaction;
5. records a link-open audit event;
6. returns the safe recipient assignment.

No geolocation API is called by opening the page.

### Explicit choice

The recipient page supports:

- **Share live location**; and
- **Share current location once**.

Before prompting, the page explains that the recipient should select “Allow
while using this site” and enable precise location. The browser permission call
occurs only after the recipient presses a sharing button.

The page automatically chooses English, Spanish, Hindi, Punjabi, or French from
browser preferences and also provides a language selector. All recipient-facing
state and error copy uses the localization table.

### One-time sharing

One-time sharing:

1. records Waiting for Permission;
2. requests one high-accuracy reading;
3. sends one validated location event;
4. stops local sharing state;
5. clears the request-scoped retry queue;
6. synchronizes Stop Sharing to the server.

The sender's request stays open at Recipient Stopped and can be resent,
regenerated, restarted by the recipient, or closed by the sender.

### Continuous sharing

Continuous sharing creates one browser `watchPosition` and keeps its watcher ID
in a ref. The client also keeps refs for the latest reading, last delivered
reading/time, connection state, request state, queue state, and stop state to
avoid stale React callback closures.

The recipient must keep the page open. The operating system may suspend the
watcher after backgrounding or screen lock.

## Stop and restart semantics

When the recipient selects **Stop sharing from this device**, the client:

- marks stop state immediately;
- clears the active geolocation watcher;
- clears in-memory references;
- clears the request-scoped IndexedDB queue;
- sends `STOP_SHARING`;
- records `RECIPIENT_STOPPED_SHARING`;
- changes sender-visible state to Recipient Stopped.

The API response explicitly states that the request remains open. Repeating the
action is safe.

While Recipient Stopped, a location POST returns `409 RECIPIENT_STOPPED`.

Restarting:

- sends `START_SHARING`;
- records `RECIPIENT_RESTARTED_SHARING`;
- changes state to Waiting for Permission;
- requests browser permission again as needed;
- resumes delivery only after the recipient's explicit action.

For both actions, the request state, audit record, and applicable in-app
notification share one MongoDB transaction. External email/provider delivery is
not attempted inside that transaction, preventing a rolled-back state change
from sending a premature message.

The recipient page states that only the sender can close the service request.

## Secure link creation and sharing

Each link token is 32 cryptographically random bytes encoded as base64url. The
database stores SHA-256 hashes, not raw tokens.

At creation, the sender can:

- copy the link;
- use the native share sheet, with clipboard fallback;
- display a QR code;
- download the QR code as SVG.

Closing the link dialog discards the only application copy of the raw token.
There is no endpoint to recover it.

Copy/share/QR actions record Message Sent best-effort. A dedicated provider
WhatsApp or SMS automation is not active in the basic sharing flow.

## Link regeneration

`POST /api/requests/:id/regenerate`:

1. requires a verified authenticated sender or same-tenant company admin;
2. rate-limits the actor/company;
3. permits only an open, unexpired request;
4. creates a new random token and hash;
5. moves the prior current hash into `replacedAccessTokenHashes`;
6. increments `tokenVersion`;
7. records actor and regeneration time;
8. clears recipient event/stop state;
9. records an audit event with `usageConsumed: false`;
10. returns the new raw URL once.

An old token resolves to `410 LINK_REPLACED`. The new token is usable and does
not consume another subscription request. The request remains `LINK_REPLACED`
until the new current token is opened; that atomic open moves it to
`LINK_OPENED`.

Regeneration has no separate client-supplied idempotency key. Its conditional
old-hash update prevents a stale concurrent write from silently succeeding, but
a caller retry after a lost successful response can rotate the link again.

## Location event contract

`POST /api/track/:token` accepts strict JSON containing:

- `deviceId`;
- UUID `clientEventId`;
- latitude from -90 through 90;
- longitude from -180 through 180;
- positive finite accuracy up to 100,000 meters;
- optional finite altitude;
- optional heading from 0 through 360;
- optional non-negative speed;
- browser capture time;
- offline-queue flag;
- optional non-negative sequence.

The capture time can be at most 24 hours old and five minutes in the future.
The request, token, company, business verification, and expiry are rechecked.

Accepted records store:

- latitude, longitude, and accuracy;
- optional altitude, heading, and speed;
- captured and received times;
- browser-geolocation source;
- client event ID, device ID, and optional sequence;
- queued-offline flag;
- tenant and request IDs;
- retention expiry.

A unique `(trackingRequestId, clientEventId)` index makes retries idempotent.
The legacy `(trackingRequestId, deviceId, sequence)` unique index provides an
additional guard when a sequence is present.

The LocationPing insert, conditional request update, related audit state, and
applicable in-app notification share one MongoDB transaction. The request
update atomically:

- changes status to Active;
- sets consent/first-location times only once;
- updates last-location and recipient-event times;
- increments ping and location counts;
- updates `latestLocation` only when the incoming capture is not older than the
  stored snapshot.

The dashboard displays six-decimal coordinates, accuracy, captured/received
times, freshness, optional speed/heading, and offline-delivery context.

## Adaptive delivery

Browser geolocation callbacks are not all transmitted. The current policy uses
time, distance, speed, and accuracy:

- first usable reading (accuracy at most 2,000 m): immediately;
- fast motion (speed at least 8 m/s or displacement at least 60 m): no sooner
  than 9 seconds and after at least 20 m;
- normal motion (speed at least 1 m/s or displacement at least 10 m): no sooner
  than 15 seconds and after at least 10 m;
- stationary: every 45 seconds;
- accuracy improvement of at least 10 m and at least 20 percent: immediately;
- reconnection: newest eligible queued/current reading immediately.

The public event limit is 900 events per token/IP per hour, leaving burst room
above expected foreground cadence. Public GET, coordinate POST, and recipient
action PATCH routes use MongoDB-backed durable token/IP and IP budgets, with a
small process-local limiter as an additional burst guard.

## Persisted freshness

`TRACKING_STALE_AFTER_SECONDS` defaults to 30 and accepts 30–3,600.
`TRACKING_OFFLINE_AFTER_SECONDS` defaults to 120 and accepts 60–86,400; the
effective offline threshold is always at least 30 seconds after the stale
threshold.
`TRACKING_MAINTENANCE_BATCH_SIZE` defaults to 40 and bounds each scheduled run
to protect serverless duration and MongoDB memory.

Dashboard reads are side-effect free. Scheduled maintenance advances bounded,
indexed batches using compare-and-set transitions; state, audit, and notification
writes commit together. A durable expiring-soon marker prevents an early page of
requests from starving later work:

- `ACTIVE` plus `lastLocationAt <= staleAt` becomes `LOCATION_STALE`;
- `ACTIVE` or `LOCATION_STALE` plus
  `lastLocationAt <= offlineAt` becomes `RECIPIENT_OFFLINE`;
- a fresh accepted location from either state atomically returns it to
  `ACTIVE`;
- `RECIPIENT_STOPPED` and terminal states are not overwritten by freshness
  transitions;
- any open request past `expiresAt` becomes `EXPIRED`.

Replacement-link requests require a client idempotency key. The raw replacement
token is never stored in plaintext: a request-bound AES-GCM recovery record is
retained only through request expiry so a timed-out response returns the same
link instead of rotating it again.

Offline is inferred solely from accepted-location age. A browser may still be
open but unable to produce an accurate point, or it may have been suspended;
do not present the state as definitive network diagnosis. The current
freshness updater persists state and the offline recipient event, but it does
not yet create a separate notification or audit record for each transition.

## Offline queue

Retryable positions use IndexedDB database `locate-now-tracking`, store
`pending-location-events`, scoped to the request. The queue:

- holds at most 100 events;
- drops events older than 24 hours;
- deduplicates by client event ID;
- orders oldest to newest;
- flushes at most 20 events per batch.

Only these failures are queued:

- network failure or timeout;
- HTTP 408, 425, or 429;
- temporary 5xx response.

These are terminal/discarded, not queued:

- invalid, unauthorized, or missing token;
- expired/closed request;
- replaced link;
- unavailable/suspended business;
- input validation failure;
- Recipient Stopped.

The queue is cleared on recipient stop and terminal link responses. IndexedDB
may be unavailable in private/restricted browser modes; the UI reports that a
failed position could not be saved.

## Coordinates and map safety

The sender can:

- copy latitude, longitude, both, or full details;
- share a static Google Maps point without sharing the tracking token;
- open Google Maps or satellite view;
- enter or paste `latitude, longitude`, whitespace-separated coordinates, or a
  supported HTTPS Google Maps coordinate URL;
- place a clearly labeled manual search pin.

Manual coordinates never overwrite the driver's latest snapshot. The parser
rejects out-of-range numbers, control/HTML characters, JavaScript schemes,
non-HTTPS URLs, and non-Google hosts.

An optional same-origin `POST /api/coordinates/reverse` accepts a finite,
in-range `{ latitude, longitude }` pair from a verified company that has the
Coordinate Search entitlement. When the provider URL and key are configured,
the server:

1. rounds the pair to a five-decimal cache bucket;
2. returns an unexpired cached value when present;
3. otherwise calls the configured HTTPS endpoint with `latitude` and
   `longitude` query parameters and a Bearer key;
4. accepts a non-empty `formattedAddress`, `display_name`, or `address` string;
5. stores the result with a configurable 1–720 hour TTL.

The response and UI must say **approximate address**. Reverse geocoding cannot
prove a street address, delivery entrance, property boundary, or the recipient's
identity. The feature remains unavailable when the provider URL/key are absent;
no browser receives the provider key.

Outbound coordinate API/webhook delivery, history export, and route replay are
not implemented.

## Retention

Each location ping receives an `expiresAt` based on the company's active
retention days, and MongoDB has a TTL index on that field. TTL cleanup is
asynchronous and should not be treated as exact-to-the-second deletion.

The request retains a latest-location snapshot even after individual ping TTL
deletion. A production retention review must decide whether and when terminal
request snapshots are also cleared.

## Recipient context limitations

The public response is an explicit allowlist containing:

- public request ID, title, recipient name, vehicle/unit, and job/work-order;
- reason for requesting location;
- requesting user and optional department;
- optional support phone;
- company display name and Verified legal name/badge;
- requested sharing duration derived from `startsAt` to `expiresAt`;
- expiry, state, and visible Test marker.

Driver phone, internal notes, account email, verification documents/results,
billing data, and internal company fields are never copied into the bearer-link
response. Existing legacy requests fall back from reason to title and from
requester to the creating user's name.

A verified company-logo field/upload and recipient logo display are not
implemented. Do not show an arbitrary remote logo URL until private branding
storage, content validation, safe image delivery, and administrator review are
defined.

## Manual test essentials

Use two devices or profiles over HTTPS:

1. Create and send a request; confirm no location prompt occurs on page load.
2. Start one-time sharing; confirm one ping, local stop, Recipient Stopped, and
   an open sender request.
3. Restart and begin live sharing; confirm Active and adaptive updates.
4. Disconnect temporarily, move, reconnect, and confirm queue flush.
5. Disconnect, then stop before reconnecting; confirm queued events never
   arrive.
6. Regenerate; confirm the old URL returns Link Replaced and the new URL works
   without another usage charge.
7. End from the sender; confirm all subsequent GET/POST/PATCH operations on the
   link are closed.
8. Verify a dispatcher cannot manage another dispatcher's request, while the
   company administrator can.
9. Suspend the business; confirm existing public links and new authenticated
   operations fail closed.
10. Repeat on Android Chrome and iPhone Safari, including background, lock,
    permission revocation, and browser reopen.
