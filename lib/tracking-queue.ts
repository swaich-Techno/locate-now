export const TRACKING_QUEUE_MAX_EVENTS = 100;
export const TRACKING_QUEUE_MAX_AGE_MS = 24 * 60 * 60 * 1_000;
export const TRACKING_QUEUE_FLUSH_BATCH_SIZE = 20;

export type TrackingQueuePayload = {
  clientEventId: string;
  capturedAt: number;
};

export type QueuedTrackingEvent<T extends TrackingQueuePayload> = {
  clientEventId: string;
  queuedAt: number;
  payload: T;
};

type StoredTrackingEvent<T extends TrackingQueuePayload> =
  QueuedTrackingEvent<T> & {
    id: string;
    scope: string;
  };

const DATABASE_NAME = "locate-now-tracking";
const DATABASE_VERSION = 1;
const STORE_NAME = "pending-location-events";

function requestResult<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("IndexedDB request failed."));
  });
}

function transactionComplete(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () =>
      reject(transaction.error ?? new Error("IndexedDB transaction aborted."));
    transaction.onerror = () =>
      reject(transaction.error ?? new Error("IndexedDB transaction failed."));
  });
}

function openTrackingQueueDatabase() {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB is unavailable."));
  }
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        const store = database.createObjectStore(STORE_NAME, {
          keyPath: "id",
        });
        store.createIndex("scope", "scope", { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Could not open the tracking queue."));
  });
}

function storedEventId(scope: string, clientEventId: string) {
  return `${scope}:${clientEventId}`;
}

export function trackingQueueScope(
  publicId: string,
  tokenVersion: number,
): string {
  if (
    !publicId ||
    publicId.length > 80 ||
    !Number.isSafeInteger(tokenVersion) ||
    tokenVersion < 1
  ) {
    throw new Error("A valid tracking request and token version are required.");
  }
  return `${publicId}:v${tokenVersion}`;
}

export function pruneTrackingQueue<T extends TrackingQueuePayload>(
  events: QueuedTrackingEvent<T>[],
  now = Date.now(),
) {
  const oldestAcceptedAt = now - TRACKING_QUEUE_MAX_AGE_MS;
  const byClientEventId = new Map<string, QueuedTrackingEvent<T>>();
  for (const event of events) {
    if (
      event.queuedAt < oldestAcceptedAt ||
      event.payload.capturedAt < oldestAcceptedAt
    ) {
      continue;
    }
    const previous = byClientEventId.get(event.clientEventId);
    if (!previous || previous.queuedAt < event.queuedAt) {
      byClientEventId.set(event.clientEventId, event);
    }
  }
  return [...byClientEventId.values()]
    .sort((first, second) => first.queuedAt - second.queuedAt)
    .slice(-TRACKING_QUEUE_MAX_EVENTS);
}

async function storedEventsForScope<T extends TrackingQueuePayload>(
  database: IDBDatabase,
  scope: string,
) {
  const transaction = database.transaction(STORE_NAME, "readonly");
  const completed = transactionComplete(transaction);
  const index = transaction.objectStore(STORE_NAME).index("scope");
  const result = await requestResult(
    index.getAll(IDBKeyRange.only(scope)) as IDBRequest<
      StoredTrackingEvent<T>[]
    >,
  );
  await completed;
  return result;
}

async function mutateScopeEvents<T extends TrackingQueuePayload>(
  database: IDBDatabase,
  scope: string,
  mutate: (
    events: QueuedTrackingEvent<T>[],
  ) => QueuedTrackingEvent<T>[],
) {
  const transaction = database.transaction(STORE_NAME, "readwrite");
  const completed = transactionComplete(transaction);
  const store = transaction.objectStore(STORE_NAME);
  const request = store.index("scope").getAll(
    IDBKeyRange.only(scope),
  ) as IDBRequest<StoredTrackingEvent<T>[]>;
  let next: QueuedTrackingEvent<T>[] = [];
  await new Promise<void>((resolve, reject) => {
    request.onerror = () =>
      reject(request.error ?? new Error("Could not update the tracking queue."));
    request.onsuccess = () => {
      const previous = request.result;
      next = mutate(previous);
      for (const event of previous) {
        store.delete(event.id);
      }
      for (const event of next) {
        const stored: StoredTrackingEvent<T> = {
          ...event,
          id: storedEventId(scope, event.clientEventId),
          scope,
        };
        store.put(stored);
      }
      resolve();
    };
  });
  await completed;
  return next;
}

async function replaceScopeEvents<T extends TrackingQueuePayload>(
  database: IDBDatabase,
  scope: string,
  events: QueuedTrackingEvent<T>[],
) {
  await mutateScopeEvents<T>(database, scope, () => events);
}

export async function readTrackingQueue<T extends TrackingQueuePayload>(
  scope: string,
) {
  const database = await openTrackingQueueDatabase();
  try {
    const stored = await storedEventsForScope<T>(database, scope);
    const current = pruneTrackingQueue(stored);
    if (current.length !== stored.length) {
      return await mutateScopeEvents<T>(
        database,
        scope,
        (latest) => pruneTrackingQueue(latest),
      );
    }
    return current;
  } finally {
    database.close();
  }
}

export async function enqueueTrackingEvent<T extends TrackingQueuePayload>(
  scope: string,
  payload: T,
) {
  const database = await openTrackingQueueDatabase();
  try {
    const next = await mutateScopeEvents<T>(
      database,
      scope,
      (current) =>
        pruneTrackingQueue([
          ...current,
          {
            clientEventId: payload.clientEventId,
            queuedAt: Date.now(),
            payload,
          },
        ]),
    );
    return next.length;
  } finally {
    database.close();
  }
}

export async function removeTrackingEvents(
  scope: string,
  clientEventIds: string[],
) {
  if (!clientEventIds.length) return;
  const database = await openTrackingQueueDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    const completed = transactionComplete(transaction);
    const store = transaction.objectStore(STORE_NAME);
    for (const clientEventId of new Set(clientEventIds)) {
      store.delete(storedEventId(scope, clientEventId));
    }
    await completed;
  } finally {
    database.close();
  }
}

export async function clearTrackingQueue(scope: string) {
  const database = await openTrackingQueueDatabase();
  try {
    await replaceScopeEvents(database, scope, []);
  } finally {
    database.close();
  }
}

export async function clearStaleTrackingQueues(
  publicId: string,
  retainedScope: string,
) {
  const database = await openTrackingQueueDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    const completed = transactionComplete(transaction);
    const request = transaction.objectStore(STORE_NAME).openCursor();
    await new Promise<void>((resolve, reject) => {
      request.onerror = () =>
        reject(request.error ?? new Error("Could not rotate the tracking queue."));
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) {
          resolve();
          return;
        }
        const value = cursor.value as StoredTrackingEvent<TrackingQueuePayload>;
        const staleScope =
          value.scope === publicId ||
          value.scope.startsWith(`${publicId}:v`);
        if (staleScope && value.scope !== retainedScope) {
          cursor.delete();
        }
        cursor.continue();
      };
    });
    await completed;
  } finally {
    database.close();
  }
}
