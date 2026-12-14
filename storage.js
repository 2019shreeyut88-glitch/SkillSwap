/* ==========================================================================
   SkillSwap — IndexedDB Persistent Storage Adapter (with localStorage mirror)
   ========================================================================== */

((root, factory) => {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.SkillSwapStorage = api;
  }
})(typeof window !== "undefined" ? window : globalThis, () => {
  const DB_NAME = "skillswap_platform_db";
  const DB_VERSION = 1;
  const STORE_NAME = "app_state";
  const STATE_KEY = "primary_state_v4";
  const THEME_KEY = "skillswap_theme_v4";
  const FALLBACK_KEY = "skillswap_state_mirror_v4";
  const SCHEMA_VERSION = 4;

  function isValidStateShape(data) {
    return Boolean(
      data &&
        data.schemaVersion === SCHEMA_VERSION &&
        Array.isArray(data.members) &&
        Array.isArray(data.offers) &&
        Array.isArray(data.slots) &&
        Array.isArray(data.bookings) &&
        Array.isArray(data.ledger) &&
        Array.isArray(data.ratings)
    );
  }

  let dbInstance = null;

  function openDatabase() {
    if (typeof indexedDB === "undefined") {
      return Promise.resolve(null);
    }
    if (dbInstance) {
      return Promise.resolve(dbInstance);
    }
    return new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (event) => {
          const db = event.target.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        };
        req.onsuccess = (event) => {
          dbInstance = event.target.result;
          resolve(dbInstance);
        };
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
  }

  function idbGet(db, key) {
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readonly");
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(key);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
  }

  function idbSet(db, key, value) {
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        const store = tx.objectStore(STORE_NAME);
        store.put(value, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (_) {
        resolve(false);
      }
    });
  }

  function safeLocalRead(key) {
    try {
      if (typeof localStorage !== "undefined") {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
      }
    } catch (_) {
      return null;
    }
    return null;
  }

  function safeLocalWrite(key, value) {
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(key, JSON.stringify(value));
        return true;
      }
    } catch (_) {
      return false;
    }
    return false;
  }

  async function loadPersistedState() {
    const db = await openDatabase();
    if (db) {
      const fromIdb = await idbGet(db, STATE_KEY);
      if (isValidStateShape(fromIdb)) {
        safeLocalWrite(FALLBACK_KEY, fromIdb);
        return fromIdb;
      }
    }
    const fromLocal = safeLocalRead(FALLBACK_KEY);
    if (isValidStateShape(fromLocal)) {
      if (db) await idbSet(db, STATE_KEY, fromLocal);
      return fromLocal;
    }
    return null;
  }

  function persistStateSyncAndAsync(stateSnapshot) {
    // Mirror synchronously to localStorage so rapid reloads never lose committed state,
    // and write through to IndexedDB as the primary browser database.
    safeLocalWrite(FALLBACK_KEY, stateSnapshot);
    openDatabase().then((db) => {
      if (db) idbSet(db, STATE_KEY, stateSnapshot);
    });
  }

  async function persistStateAsync(stateSnapshot) {
    safeLocalWrite(FALLBACK_KEY, stateSnapshot);
    const db = await openDatabase();
    if (db) {
      return idbSet(db, STATE_KEY, stateSnapshot);
    }
    return true;
  }

  async function loadTheme() {
    const db = await openDatabase();
    if (db) {
      const t = await idbGet(db, THEME_KEY);
      if (t === "dark" || t === "light") return t;
    }
    const local = safeLocalRead(THEME_KEY);
    return local === "dark" ? "dark" : "light";
  }

  function persistTheme(theme) {
    const clean = theme === "dark" ? "dark" : "light";
    safeLocalWrite(THEME_KEY, clean);
    openDatabase().then((db) => {
      if (db) idbSet(db, THEME_KEY, clean);
    });
  }

  return {
    DB_NAME,
    STATE_KEY,
    THEME_KEY,
    FALLBACK_KEY,
    SCHEMA_VERSION,
    loadPersistedState,
    persistStateSyncAndAsync,
    persistStateAsync,
    loadTheme,
    persistTheme
  };
});
