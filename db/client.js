/**
 * Database & API Adapter
 * Uses localStorage in offline/local mode and routes to REST API when API_BASE_URL is configured.
 */
(function (root) {
  'use strict';

  const memoryFallback = {};

  function getConfig() {
    return (root.ACLCLibrary && root.ACLCLibrary.config) || {
      apiBaseUrl: '',
      apiKey: '',
      storageMode: 'local',
      storageKey: 'aclc_ormoc_library_state_v1',
      defaults: { loanPeriodDays: 14, overdueFineRate: 10, maxConcurrentLoans: 3, facultyLoanDays: 30 },
    };
  }

  function isRemoteMode() {
    const cfg = getConfig();
    return Boolean(cfg.apiBaseUrl) && cfg.storageMode === 'remote';
  }

  function readStorage(key) {
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
      }
    } catch (_) {
      // Fallback to in-memory store if storage is restricted
    }
    return memoryFallback[key] ? JSON.parse(memoryFallback[key]) : null;
  }

  function writeStorage(key, value) {
    const serialized = JSON.stringify(value);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, serialized);
        return;
      }
    } catch (_) {
      // Fallback to in-memory store
    }
    memoryFallback[key] = serialized;
  }

  function clearStorage(key) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(key);
      }
    } catch (_) {
      // Ignore
    }
    delete memoryFallback[key];
  }

  async function remoteRequest(path, options = {}) {
    const cfg = getConfig();
    const headers = {
      'Content-Type': 'application/json',
      ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
      ...(options.headers || {}),
    };
    const response = await fetch(`${cfg.apiBaseUrl.replace(/\/$/, '')}${path}`, {
      ...options,
      headers,
    });
    if (!response.ok) {
      throw new Error(`Request failed (${response.status})`);
    }
    return response.status === 204 ? null : response.json();
  }

  const db = {
    isRemoteMode,
    loadState() {
      const cfg = getConfig();
      const seedFn = root.ACLCLibrary && root.ACLCLibrary.seed && root.ACLCLibrary.seed.getSeedData;
      const saved = readStorage(cfg.storageKey);
      if (saved && saved.kpis && Array.isArray(saved.catalogTitles)) {
        return saved;
      }
      const initial = seedFn ? seedFn(cfg.defaults) : {};
      writeStorage(cfg.storageKey, initial);
      return initial;
    },
    saveState(state) {
      const cfg = getConfig();
      writeStorage(cfg.storageKey, state);
    },
    resetState() {
      const cfg = getConfig();
      clearStorage(cfg.storageKey);
      return this.loadState();
    },
    remoteRequest,
  };

  root.ACLCLibrary = root.ACLCLibrary || {};
  root.ACLCLibrary.db = db;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = db;
  }
})(typeof window !== 'undefined' ? window : globalThis);
