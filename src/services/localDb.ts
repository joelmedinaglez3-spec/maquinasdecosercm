/**
 * Local in-device database (localStorage + IndexedDB + BroadcastChannel)
 * Replaces Firebase Firestore/Storage runtime calls while preserving the same
 * reactive subscription and transactional interface.
 *
 * NOTE: Data is stored exclusively on this device/browser. Multiple tabs or
 * portals opened on the same device sync in real time via BroadcastChannel.
 */

const STORAGE_PREFIX = 'cm_local_db_v1:';
const INDEX_KEY = 'cm_local_db_v1:__collections__';
const CHANNEL_NAME = 'cm_talleres_medina_db';
const IDB_NAME = 'cm_talleres_medina_media';
const IDB_STORE = 'photos';
const IDB_VERSION = 1;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const detail = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
  };
  console.error('LocalDB Error:', JSON.stringify(detail));
  throw new Error(detail.error);
}

export interface LocalDbHandle {
  readonly kind: 'local-db';
}

export const db: LocalDbHandle = { kind: 'local-db' };

export interface CollectionRef {
  readonly refType: 'collection';
  readonly path: string;
}

export interface DocRef {
  readonly refType: 'doc';
  readonly path: string;
  readonly collectionPath: string;
  readonly id: string;
}

type WhereOp = '==' | '>=';

interface WhereConstraint {
  readonly type: 'where';
  readonly field: string;
  readonly op: WhereOp;
  readonly value: unknown;
}

interface OrderByConstraint {
  readonly type: 'orderBy';
  readonly field: string;
  readonly direction: 'asc' | 'desc';
}

interface LimitConstraint {
  readonly type: 'limit';
  readonly count: number;
}

export type QueryConstraint = WhereConstraint | OrderByConstraint | LimitConstraint;

export interface QueryRef {
  readonly refType: 'query';
  readonly path: string;
  readonly constraints: QueryConstraint[];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DocumentData = Record<string, any>;

export interface LocalDocSnapshot<T = DocumentData> {
  readonly id: string;
  readonly ref: DocRef;
  exists(): boolean;
  data(): T;
}

export interface LocalQuerySnapshot<T = DocumentData> {
  readonly docs: LocalDocSnapshot<T>[];
  readonly empty: boolean;
  readonly size: number;
}

// =========================================================================
// IndexedDB Media Store (for photos so localStorage never overflows)
// =========================================================================
const photoCache = new Map<string, string>();
let idbPromise: Promise<IDBDatabase | null> | null = null;

function openMediaDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (idbPromise) return idbPromise;

  idbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const database = req.result;
        if (!database.objectStoreNames.contains(IDB_STORE)) {
          database.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return idbPromise;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('No se pudo leer la imagen.'));
    reader.readAsDataURL(blob);
  });
}

async function idbGetPhoto(storagePath: string): Promise<string | null> {
  if (photoCache.has(storagePath)) return photoCache.get(storagePath)!;
  const database = await openMediaDb();
  if (!database) return null;
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(storagePath);
      req.onsuccess = () => {
        const val = typeof req.result === 'string' ? req.result : null;
        if (val) photoCache.set(storagePath, val);
        resolve(val);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPutPhoto(storagePath: string, dataUrl: string): Promise<void> {
  photoCache.set(storagePath, dataUrl);
  const database = await openMediaDb();
  if (!database) return;
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(dataUrl, storagePath);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbDeletePhoto(storagePath: string): Promise<void> {
  photoCache.delete(storagePath);
  const database = await openMediaDb();
  if (!database) return;
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.delete(storagePath);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function saveLocalPhotoBlob(storagePath: string, blob: Blob): Promise<string> {
  const dataUrl = await blobToDataUrl(blob);
  await idbPutPhoto(storagePath, dataUrl);
  return dataUrl;
}

export async function deleteLocalPhotoBlob(storagePath: string): Promise<void> {
  await idbDeletePhoto(storagePath);
}

const mediaUrlCache = new Map<string, string>();

export async function saveLocalMediaBlob(storagePath: string, blob: Blob): Promise<string> {
  const prev = mediaUrlCache.get(storagePath);
  if (prev && prev.startsWith('blob:')) {
    try {
      URL.revokeObjectURL(prev);
    } catch {
      // Ignore revoke errors
    }
  }
  const database = await openMediaDb();
  if (database) {
    await new Promise<void>((resolve) => {
      try {
        const tx = database.transaction(IDB_STORE, 'readwrite');
        const store = tx.objectStore(IDB_STORE);
        store.put(blob, storagePath);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  const objectUrl = URL.createObjectURL(blob);
  mediaUrlCache.set(storagePath, objectUrl);
  return objectUrl;
}

export async function getLocalMediaUrl(storagePath: string): Promise<string | null> {
  if (mediaUrlCache.has(storagePath)) return mediaUrlCache.get(storagePath)!;
  if (photoCache.has(storagePath)) return photoCache.get(storagePath)!;
  const database = await openMediaDb();
  if (!database) return null;
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(storagePath);
      req.onsuccess = () => {
        const result = req.result;
        if (result instanceof Blob) {
          const objectUrl = URL.createObjectURL(result);
          mediaUrlCache.set(storagePath, objectUrl);
          resolve(objectUrl);
        } else if (typeof result === 'string' && result) {
          photoCache.set(storagePath, result);
          resolve(result);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function deleteLocalMediaBlob(storagePath: string): Promise<void> {
  const cached = mediaUrlCache.get(storagePath);
  if (cached && cached.startsWith('blob:')) {
    try {
      URL.revokeObjectURL(cached);
    } catch {
      // Ignore revoke errors
    }
  }
  mediaUrlCache.delete(storagePath);
  await idbDeletePhoto(storagePath);
}

// =========================================================================
// Structured Collection Storage (localStorage + real-time listeners)
// =========================================================================
type CollectionMap = Record<string, Record<string, unknown>>;

const memoryFallback = new Map<string, string>();
const listeners = new Map<string, Set<() => void>>();

let channel: BroadcastChannel | null = null;
function getChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!channel) {
    try {
      channel = new BroadcastChannel(CHANNEL_NAME);
      channel.onmessage = (event) => {
        const colPath = event.data?.collectionPath;
        if (typeof colPath === 'string') {
          notifyLocalListeners(colPath);
        }
      };
    } catch {
      channel = null;
    }
  }
  return channel;
}

function safeReadItem(key: string): string | null {
  if (typeof window === 'undefined') return memoryFallback.get(key) ?? null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return memoryFallback.get(key) ?? null;
  }
}

function safeWriteItem(key: string, value: string): void {
  if (typeof window === 'undefined') {
    memoryFallback.set(key, value);
    return;
  }
  try {
    window.localStorage.setItem(key, value);
  } catch {
    memoryFallback.set(key, value);
    throw new Error(
      'El almacenamiento local del navegador está lleno. Elimina registros o fotografías antiguas para liberar espacio.',
    );
  }
}

function registerCollectionPath(colPath: string): void {
  try {
    const raw = safeReadItem(INDEX_KEY);
    const list: string[] = raw ? (JSON.parse(raw) as string[]) : [];
    if (!list.includes(colPath)) {
      list.push(colPath);
      safeWriteItem(INDEX_KEY, JSON.stringify(list));
    }
  } catch {
    // Ignore index errors
  }
}

function readCollection(colPath: string): CollectionMap {
  const raw = safeReadItem(STORAGE_PREFIX + colPath);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as CollectionMap) : {};
  } catch {
    return {};
  }
}

function writeCollection(colPath: string, map: CollectionMap): void {
  const isPhotos = colPath.endsWith('/photos');
  const isBlogPosts = colPath === 'blogPosts';
  let toPersist = map;
  if (isPhotos || isBlogPosts) {
    const slim: CollectionMap = {};
    for (const [id, data] of Object.entries(map)) {
      const copy = { ...data };
      if (
        isPhotos &&
        typeof copy.storagePath === 'string' &&
        typeof copy.imageUrl === 'string' &&
        copy.imageUrl.startsWith('data:')
      ) {
        photoCache.set(copy.storagePath, copy.imageUrl);
        copy.imageUrl = '';
      }
      if (
        isBlogPosts &&
        typeof copy.mediaStoragePath === 'string' &&
        typeof copy.mediaUrl === 'string' &&
        (copy.mediaUrl.startsWith('data:') || copy.mediaUrl.startsWith('blob:'))
      ) {
        copy.mediaUrl = '';
      }
      slim[id] = copy;
    }
    toPersist = slim;
  }
  safeWriteItem(STORAGE_PREFIX + colPath, JSON.stringify(toPersist));
  registerCollectionPath(colPath);
}

function notifyLocalListeners(colPath: string): void {
  const set = listeners.get(colPath);
  if (!set) return;
  set.forEach((cb) => cb());
}

function emitCollectionChange(colPath: string): void {
  notifyLocalListeners(colPath);
  try {
    getChannel()?.postMessage({ collectionPath: colPath });
  } catch {
    // Ignore broadcast errors
  }
}

if (typeof window !== 'undefined') {
  getChannel();
  window.addEventListener('storage', (event) => {
    if (!event.key || !event.key.startsWith(STORAGE_PREFIX)) return;
    const colPath = event.key.slice(STORAGE_PREFIX.length);
    if (colPath && colPath !== '__collections__') {
      notifyLocalListeners(colPath);
    }
  });
}

function cloneData<T>(value: T): T {
  try {
    return JSON.parse(JSON.stringify(value)) as T;
  } catch {
    return value;
  }
}

function hydratePhotoIfCached(colPath: string, data: Record<string, unknown>): Record<string, unknown> {
  if (!colPath.endsWith('/photos')) return data;
  const storagePath = typeof data.storagePath === 'string' ? data.storagePath : null;
  if (!storagePath) return data;
  const cached = photoCache.get(storagePath);
  if (cached) {
    return { ...data, imageUrl: cached };
  }
  return data;
}

function scheduleMissingPhotoHydration(colPath: string, docs: Record<string, unknown>[]): void {
  if (!colPath.endsWith('/photos')) return;
  const missing = docs
    .filter((d) => typeof d.storagePath === 'string' && !photoCache.has(d.storagePath) && !d.imageUrl)
    .map((d) => d.storagePath as string);
  if (missing.length === 0) return;

  Promise.all(missing.map((p) => idbGetPhoto(p)))
    .then((results) => {
      if (results.some(Boolean)) {
        notifyLocalListeners(colPath);
      }
    })
    .catch(() => {});
}

// =========================================================================
// Public Firestore-compatible API
// =========================================================================
function joinPath(segments: string[]): string {
  return segments
    .flatMap((s) => s.split('/'))
    .map((s) => s.trim())
    .filter(Boolean)
    .join('/');
}

export function collection(_db: LocalDbHandle | string, ...segments: string[]): CollectionRef {
  const path = joinPath(segments);
  return { refType: 'collection', path };
}

export function doc(_db: LocalDbHandle | CollectionRef, ...segments: string[]): DocRef {
  const path = joinPath(segments);
  const parts = path.split('/');
  const id = parts[parts.length - 1] || '';
  const collectionPath = parts.slice(0, -1).join('/');
  return { refType: 'doc', path, collectionPath, id };
}

export function where(field: string, op: WhereOp, value: unknown): WhereConstraint {
  return { type: 'where', field, op, value };
}

export function orderBy(field: string, direction: 'asc' | 'desc' = 'asc'): OrderByConstraint {
  return { type: 'orderBy', field, direction };
}

export function limit(count: number): LimitConstraint {
  return { type: 'limit', count };
}

export function query(
  refOrQuery: CollectionRef | QueryRef,
  ...constraints: QueryConstraint[]
): QueryRef {
  const prev = refOrQuery.refType === 'query' ? refOrQuery.constraints : [];
  return {
    refType: 'query',
    path: refOrQuery.path,
    constraints: [...prev, ...constraints],
  };
}

function compareValues(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === undefined || a === null) return 1;
  if (b === undefined || b === null) return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b));
}

function evaluateQuery<T = DocumentData>(refOrQuery: CollectionRef | QueryRef): LocalQuerySnapshot<T> {
  const colPath = refOrQuery.path;
  const map = readCollection(colPath);
  const constraints = refOrQuery.refType === 'query' ? refOrQuery.constraints : [];

  let entries = Object.entries(map).map(([id, rawData]) => ({
    id,
    data: hydratePhotoIfCached(colPath, cloneData(rawData)),
  }));

  scheduleMissingPhotoHydration(
    colPath,
    entries.map((e) => e.data),
  );

  for (const c of constraints) {
    if (c.type === 'where') {
      entries = entries.filter((entry) => {
        const val = entry.data[c.field];
        if (c.op === '==') return val === c.value;
        if (c.op === '>=') {
          if (val === undefined || val === null) return false;
          if (typeof val === 'number' && typeof c.value === 'number') return val >= c.value;
          return String(val) >= String(c.value);
        }
        return false;
      });
    }
  }

  const orderConstraints = constraints.filter((c): c is OrderByConstraint => c.type === 'orderBy');
  if (orderConstraints.length > 0) {
    entries.sort((a, b) => {
      for (const oc of orderConstraints) {
        const cmp = compareValues(a.data[oc.field], b.data[oc.field]);
        if (cmp !== 0) return oc.direction === 'desc' ? -cmp : cmp;
      }
      return 0;
    });
  }

  const limitConstraint = constraints.find((c): c is LimitConstraint => c.type === 'limit');
  if (limitConstraint) {
    entries = entries.slice(0, Math.max(0, limitConstraint.count));
  }

  const docs: LocalDocSnapshot<T>[] = entries.map((entry) => ({
    id: entry.id,
    ref: doc(db, colPath, entry.id),
    exists: () => true,
    data: () => entry.data as T,
  }));

  return {
    docs,
    empty: docs.length === 0,
    size: docs.length,
  };
}

function evaluateDoc<T = DocumentData>(docRef: DocRef): LocalDocSnapshot<T> {
  const map = readCollection(docRef.collectionPath);
  const raw = map[docRef.id];
  const exists = raw !== undefined;
  const data = exists ? hydratePhotoIfCached(docRef.collectionPath, cloneData(raw)) : undefined;
  if (data) scheduleMissingPhotoHydration(docRef.collectionPath, [data]);
  return {
    id: docRef.id,
    ref: docRef,
    exists: () => exists,
    data: () => data as T,
  };
}

export async function getDoc<T = DocumentData>(docRef: DocRef): Promise<LocalDocSnapshot<T>> {
  const snap = evaluateDoc<T>(docRef);
  if (snap.exists() && docRef.collectionPath.endsWith('/photos')) {
    const data = snap.data() as Record<string, unknown>;
    if (typeof data.storagePath === 'string' && !data.imageUrl) {
      const url = await idbGetPhoto(data.storagePath);
      if (url) {
        const hydrated = { ...data, imageUrl: url } as T;
        return {
          ...snap,
          data: () => hydrated,
        };
      }
    }
  }
  return snap;
}

export async function getDocs<T = DocumentData>(
  refOrQuery: CollectionRef | QueryRef,
): Promise<LocalQuerySnapshot<T>> {
  const snap = evaluateQuery<T>(refOrQuery);
  if (refOrQuery.path.endsWith('/photos') && snap.docs.length > 0) {
    const hydratedDocs = await Promise.all(
      snap.docs.map(async (d) => {
        const data = d.data() as Record<string, unknown>;
        if (typeof data.storagePath === 'string' && !data.imageUrl) {
          const url = await idbGetPhoto(data.storagePath);
          if (url) {
            const hydrated = { ...data, imageUrl: url } as T;
            return { ...d, data: () => hydrated };
          }
        }
        return d;
      }),
    );
    return {
      docs: hydratedDocs,
      empty: hydratedDocs.length === 0,
      size: hydratedDocs.length,
    };
  }
  return snap;
}

export async function setDoc(
  docRef: DocRef,
  data: object,
  options?: { merge?: boolean },
): Promise<void> {
  const map = readCollection(docRef.collectionPath);
  const nextData = options?.merge && map[docRef.id]
    ? { ...map[docRef.id], ...cloneData(data as Record<string, unknown>) }
    : cloneData(data as Record<string, unknown>);
  map[docRef.id] = nextData;
  writeCollection(docRef.collectionPath, map);
  emitCollectionChange(docRef.collectionPath);
}

export async function updateDoc(docRef: DocRef, updates: object): Promise<void> {
  const map = readCollection(docRef.collectionPath);
  if (!(docRef.id in map)) {
    throw new Error(`No existe el documento ${docRef.path}.`);
  }
  map[docRef.id] = { ...map[docRef.id], ...cloneData(updates as Record<string, unknown>) };
  writeCollection(docRef.collectionPath, map);
  emitCollectionChange(docRef.collectionPath);
}

export async function deleteDoc(docRef: DocRef): Promise<void> {
  const map = readCollection(docRef.collectionPath);
  if (docRef.id in map) {
    delete map[docRef.id];
    writeCollection(docRef.collectionPath, map);
    emitCollectionChange(docRef.collectionPath);
  }
}

export interface LocalBatch {
  set(docRef: DocRef, data: object, options?: { merge?: boolean }): void;
  update(docRef: DocRef, updates: object): void;
  delete(docRef: DocRef): void;
  commit(): Promise<void>;
}

export function writeBatch(_db: LocalDbHandle): LocalBatch {
  const ops: Array<
    | { kind: 'set'; ref: DocRef; data: Record<string, unknown>; merge?: boolean }
    | { kind: 'update'; ref: DocRef; data: Record<string, unknown> }
    | { kind: 'delete'; ref: DocRef }
  > = [];

  return {
    set(ref, data, options) {
      ops.push({ kind: 'set', ref, data: data as Record<string, unknown>, merge: options?.merge });
    },
    update(ref, data) {
      ops.push({ kind: 'update', ref, data: data as Record<string, unknown> });
    },
    delete(ref) {
      ops.push({ kind: 'delete', ref });
    },
    async commit() {
      const touched = new Set<string>();
      const working = new Map<string, CollectionMap>();

      const getMap = (colPath: string): CollectionMap => {
        if (!working.has(colPath)) working.set(colPath, readCollection(colPath));
        return working.get(colPath)!;
      };

      for (const op of ops) {
        const map = getMap(op.ref.collectionPath);
        if (op.kind === 'set') {
          map[op.ref.id] =
            op.merge && map[op.ref.id]
              ? { ...map[op.ref.id], ...cloneData(op.data) }
              : cloneData(op.data);
          touched.add(op.ref.collectionPath);
        } else if (op.kind === 'update') {
          if (op.ref.id in map) {
            map[op.ref.id] = { ...map[op.ref.id], ...cloneData(op.data) };
            touched.add(op.ref.collectionPath);
          }
        } else {
          if (op.ref.id in map) {
            delete map[op.ref.id];
            touched.add(op.ref.collectionPath);
          }
        }
      }

      touched.forEach((colPath) => {
        writeCollection(colPath, working.get(colPath)!);
      });
      touched.forEach((colPath) => emitCollectionChange(colPath));
    },
  };
}

export interface LocalTransaction {
  get<T = DocumentData>(docRef: DocRef): Promise<LocalDocSnapshot<T>>;
  set(docRef: DocRef, data: object, options?: { merge?: boolean }): void;
  update(docRef: DocRef, updates: object): void;
  delete(docRef: DocRef): void;
}

export async function runTransaction<T>(
  _db: LocalDbHandle,
  updateFunction: (tx: LocalTransaction) => Promise<T>,
): Promise<T> {
  const batch = writeBatch(db);
  const tx: LocalTransaction = {
    async get<R = DocumentData>(docRef: DocRef) {
      return evaluateDoc<R>(docRef);
    },
    set(docRef, data, options) {
      batch.set(docRef, data, options);
    },
    update(docRef, updates) {
      batch.update(docRef, updates);
    },
    delete(docRef) {
      batch.delete(docRef);
    },
  };
  const result = await updateFunction(tx);
  await batch.commit();
  return result;
}

export function onSnapshot<T = DocumentData>(
  target: DocRef,
  onNext: (snap: LocalDocSnapshot<T>) => void,
  onError?: (err: unknown) => void,
): () => void;
export function onSnapshot<T = DocumentData>(
  target: CollectionRef | QueryRef,
  onNext: (snap: LocalQuerySnapshot<T>) => void,
  onError?: (err: unknown) => void,
): () => void;
export function onSnapshot<T = DocumentData>(
  target: DocRef | CollectionRef | QueryRef,
  onNext: ((snap: LocalDocSnapshot<T>) => void) | ((snap: LocalQuerySnapshot<T>) => void),
  onError?: (err: unknown) => void,
): () => void {
  const colPath = target.refType === 'doc' ? target.collectionPath : target.path;

  const emit = () => {
    try {
      if (target.refType === 'doc') {
        (onNext as (snap: LocalDocSnapshot<T>) => void)(evaluateDoc<T>(target));
      } else {
        (onNext as (snap: LocalQuerySnapshot<T>) => void)(evaluateQuery<T>(target));
      }
    } catch (err) {
      if (onError) onError(err);
      else console.error(err);
    }
  };

  if (!listeners.has(colPath)) {
    listeners.set(colPath, new Set());
  }
  const set = listeners.get(colPath)!;
  set.add(emit);

  // Emit initial snapshot asynchronously on next microtask to match Firestore behavior
  queueMicrotask(emit);

  return () => {
    set.delete(emit);
    if (set.size === 0) listeners.delete(colPath);
  };
}
