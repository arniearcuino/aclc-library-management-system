/**
 * Database & API Adapter
 * Uses localStorage in offline/local mode and routes to REST API when API_BASE_URL is configured.
 */
(function (root) {
  'use strict';

  const memoryFallback = {};
  const AUTH_TOKEN_KEY = 'aclc_library_auth_token';
  let memoryAuthToken = '';

  function getConfig() {
    return (root.ACLCLibrary && root.ACLCLibrary.config) || {
      apiBaseUrl: '',
      apiKey: '',
      apiTimeoutMs: 8000,
      authRequired: false,
      startCleanSlate: true,
      storageMode: 'local',
      storageKey: 'aclc_ormoc_library_state_v2',
      defaults: { loanPeriodDays: 14, overdueFineRate: 10, maxConcurrentLoans: 3, facultyLoanDays: 30 },
    };
  }

  function isRemoteMode() {
    const cfg = getConfig();
    return Boolean(cfg.apiBaseUrl) && cfg.storageMode === 'remote';
  }

  function isAuthRequired() {
    const cfg = getConfig();
    return Boolean(cfg.authRequired);
  }

  function getAuthToken() {
    try {
      if (typeof sessionStorage !== 'undefined') {
        const sTok = sessionStorage.getItem(AUTH_TOKEN_KEY);
        if (sTok) return sTok;
      }
      if (typeof localStorage !== 'undefined') {
        const lTok = localStorage.getItem(AUTH_TOKEN_KEY);
        if (lTok) return lTok;
      }
    } catch (_) {
      // Fallback to memory
    }
    return memoryAuthToken;
  }

  function setAuthToken(token) {
    const clean = String(token || '').trim();
    memoryAuthToken = clean;
    try {
      if (typeof sessionStorage !== 'undefined') {
        if (clean) sessionStorage.setItem(AUTH_TOKEN_KEY, clean);
        else sessionStorage.removeItem(AUTH_TOKEN_KEY);
      }
      if (typeof localStorage !== 'undefined') {
        if (clean) localStorage.setItem(AUTH_TOKEN_KEY, clean);
        else localStorage.removeItem(AUTH_TOKEN_KEY);
      }
    } catch (_) {
      // Ignore
    }
  }

  function clearAuthToken() {
    setAuthToken('');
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
    const token = getAuthToken() || cfg.apiKey || '';
    const headers = {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    };
    const timeoutMs = Number(options.timeoutMs ?? cfg.apiTimeoutMs ?? 8000) || 8000;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

    try {
      const response = await fetch(`${cfg.apiBaseUrl.replace(/\/$/, '')}${path}`, {
        ...options,
        headers,
        signal: options.signal || (controller ? controller.signal : undefined),
      });
      if (!response.ok) {
        throw new Error(`Request failed (${response.status})`);
      }
      return response.status === 204 ? null : response.json();
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw new Error(`Request timed out after ${timeoutMs}ms`);
      }
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function hydrateStateDefaults(saved, seedApi, cfg) {
    const base = seedApi && seedApi.getSeedData ? seedApi.getSeedData(cfg.defaults) : {};
    if (!Array.isArray(saved.academicCalendar)) {
      saved.academicCalendar = base.academicCalendar || [];
    }
    if (!Number.isFinite(Number(saved.nextMemberSeq))) {
      saved.nextMemberSeq = base.nextMemberSeq || 1;
    }
    if (!Number.isFinite(Number(saved.nextReceiptSeq))) {
      saved.nextReceiptSeq = base.nextReceiptSeq || 1;
    }
    return saved;
  }

  const db = {
    isRemoteMode,
    isAuthRequired,
    getAuthToken,
    setAuthToken,
    clearAuthToken,
    loadState() {
      const cfg = getConfig();
      const seedApi = root.ACLCLibrary && root.ACLCLibrary.seed;
      const saved = readStorage(cfg.storageKey);
      if (saved && saved.kpis && Array.isArray(saved.catalogTitles)) {
        return hydrateStateDefaults(saved, seedApi, cfg);
      }
      const initial = cfg.startCleanSlate
        ? (seedApi && seedApi.getEmptyData ? seedApi.getEmptyData(cfg.defaults) : {})
        : (seedApi && seedApi.getSeedData ? seedApi.getSeedData(cfg.defaults) : {});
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
      const seedApi = root.ACLCLibrary && root.ACLCLibrary.seed;
      const initial = seedApi && seedApi.getSeedData ? seedApi.getSeedData(cfg.defaults) : {};
      writeStorage(cfg.storageKey, initial);
      return initial;
    },
    wipeToCleanSlate() {
      const cfg = getConfig();
      clearStorage(cfg.storageKey);
      const seedApi = root.ACLCLibrary && root.ACLCLibrary.seed;
      const empty = seedApi && seedApi.getEmptyData ? seedApi.getEmptyData(cfg.defaults) : {};
      writeStorage(cfg.storageKey, empty);
      return empty;
    },
    remoteRequest,
  };

  root.ACLCLibrary = root.ACLCLibrary || {};
  root.ACLCLibrary.db = db;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = db;
  }
})(typeof window !== 'undefined' ? window : globalThis);
