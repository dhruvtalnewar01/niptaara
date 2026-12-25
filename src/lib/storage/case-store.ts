import type { NiptaaraCaseRecord } from "@/types/case";

const DB_NAME = "niptaara_db";
const STORE_NAME = "cases";
const DB_VERSION = 1;
const LOCAL_STORAGE_KEY = "niptaara_cases_v1";

function isBrowser(): boolean {
  return typeof window !== "undefined";
}

function sortCasesDescending(cases: NiptaaraCaseRecord[]): NiptaaraCaseRecord[] {
  return [...cases].sort((a, b) => {
    const createdCmp = b.createdAtIso.localeCompare(a.createdAtIso);
    if (createdCmp !== 0) return createdCmp;
    return b.updatedAtIso.localeCompare(a.updatedAtIso);
  });
}

function isValidCaseRecord(value: unknown): value is NiptaaraCaseRecord {
  if (!value || typeof value !== "object") return false;
  const r = value as Record<string, unknown>;
  return (
    typeof r.id === "string" &&
    typeof r.createdAtIso === "string" &&
    typeof r.updatedAtIso === "string" &&
    typeof r.languageCode === "string" &&
    typeof r.status === "string" &&
    typeof r.sourceFileName === "string"
  );
}

function readLocalStorageCases(): NiptaaraCaseRecord[] {
  if (!isBrowser()) return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return sortCasesDescending(parsed.filter(isValidCaseRecord));
  } catch {
    return [];
  }
}

function writeLocalStorageCases(cases: NiptaaraCaseRecord[]): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(
      LOCAL_STORAGE_KEY,
      JSON.stringify(sortCasesDescending(cases))
    );
  } catch {
    // Ignore storage quota or private-mode security errors cleanly
  }
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isBrowser() || typeof window.indexedDB === "undefined") {
      reject(new Error("IndexedDB is unavailable."));
      return;
    }

    let request: IDBOpenDBRequest;
    try {
      request = window.indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      reject(err instanceof Error ? err : new Error("Failed to open IndexedDB."));
      return;
    }

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("createdAtIso", "createdAtIso", { unique: false });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
      };
      resolve(db);
    };

    request.onerror = () => {
      reject(request.error ?? new Error("IndexedDB open error."));
    };

    request.onblocked = () => {
      reject(new Error("IndexedDB open blocked."));
    };
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  executor: (store: IDBObjectStore) => Promise<T>
): Promise<T> {
  const db = await openDatabase();
  try {
    const tx = db.transaction(STORE_NAME, mode);
    const store = tx.objectStore(STORE_NAME);
    const result = await executor(store);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed."));
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted."));
    });
    return result;
  } finally {
    db.close();
  }
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB request error."));
  });
}

/**
 * Lists all saved Niptaara cases ordered newest-first by `createdAtIso`.
 */
export async function listCases(): Promise<NiptaaraCaseRecord[]> {
  if (!isBrowser()) return [];

  try {
    const records = await withStore("readonly", async (store) => {
      const raw = await requestToPromise(store.getAll());
      return Array.isArray(raw) ? raw.filter(isValidCaseRecord) : [];
    });
    return sortCasesDescending(records);
  } catch {
    return readLocalStorageCases();
  }
}

/**
 * Retrieves a single saved Niptaara case by UUID, or `null` if missing.
 */
export async function getCaseById(id: string): Promise<NiptaaraCaseRecord | null> {
  if (!isBrowser() || !id.trim()) return null;

  try {
    const record = await withStore("readonly", async (store) => {
      const raw = await requestToPromise(store.get(id));
      return isValidCaseRecord(raw) ? raw : null;
    });
    return record;
  } catch {
    const local = readLocalStorageCases();
    return local.find((item) => item.id === id) ?? null;
  }
}

/**
 * Persists or updates a Niptaara case record in IndexedDB (or localStorage fallback).
 */
export async function saveCase(record: NiptaaraCaseRecord): Promise<void> {
  if (!isBrowser()) return;

  try {
    await withStore("readwrite", async (store) => {
      await requestToPromise(store.put(record));
    });
  } catch {
    const existing = readLocalStorageCases().filter((item) => item.id !== record.id);
    existing.push(record);
    writeLocalStorageCases(existing);
  }
}

/**
 * Deletes a single case record by ID from IndexedDB (or localStorage fallback).
 */
export async function deleteCase(id: string): Promise<void> {
  if (!isBrowser() || !id.trim()) return;

  try {
    await withStore("readwrite", async (store) => {
      await requestToPromise(store.delete(id));
    });
  } catch {
    const remaining = readLocalStorageCases().filter((item) => item.id !== id);
    writeLocalStorageCases(remaining);
  }
}

/**
 * Clears all stored Niptaara cases from IndexedDB and localStorage fallback.
 */
export async function clearAllCases(): Promise<void> {
  if (!isBrowser()) return;

  try {
    await withStore("readwrite", async (store) => {
      await requestToPromise(store.clear());
    });
  } catch {
    // Fallback cleared below as well
  }

  try {
    window.localStorage.removeItem(LOCAL_STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}
