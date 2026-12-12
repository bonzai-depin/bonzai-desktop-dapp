/**
 * BonzAI — Shared Generation State Store
 * Maintains Socket.IO connection and generation progress state across view navigation.
 * This allows progress bars to persist when users switch between tabs.
 */

import { userFacingError } from '../services/userFacingError.js';
import { reactive, readonly } from 'vue';
import { io } from 'socket.io-client';
import { getHttpErrorMessage } from '../services/auth.service.js';
import { requestTask } from './taskJournal.js';
import { isWeb } from '../services/host.js';

const API_BASE =
  (typeof process !== 'undefined' && process.env?.VITE_API_BASE) ||
  (typeof window !== 'undefined' && window?.electronAPI?.env?.API_BASE) ||
  'http://127.0.0.1:65000';

const WS_GEN = `${API_BASE}/generation`;

const socketOpts = {
  // A browser has no local media server to listen to: the socket exists and stays closed.
  autoConnect: !isWeb,
  transports: ['polling', 'websocket'],
  upgrade: true,
  forceNew: false, // Reuse connection
  timeout: 10000,
  reconnection: true,
  reconnectionAttempts: 60,
  reconnectionDelay: 1000,
  path: '/socket.io',
};

// Singleton socket instance
let genSocket = null;

// Shared generation state for each modality
const state = reactive({
  // Global lock - only one generation at a time
  globalLock: {
    isLocked: false,
    lockedBy: null, // which modality holds the lock
    startedAt: null,
  },
  // Per-modality generation state
  image: {
    active: false,
    id: null,
    pct: 0,
    stage: 'idle',
    error: null,
    blocked: false,
  },
  video: {
    active: false,
    id: null,
    pct: 0,
    stage: 'idle',
    error: null,
    blocked: false,
  },
  audio: {
    active: false,
    id: null,
    pct: 0,
    stage: 'idle',
    error: null,
    blocked: false,
  },
  text: {
    active: false,
    id: null,
    pct: 0,
    stage: 'idle',
    error: null,
    blocked: false,
  },
  '3d': {
    active: false,
    id: null,
    pct: 0,
    stage: 'idle',
    error: null,
    blocked: false,
  },
  // Mapping of generation_id -> modality for routing events
  _idToModality: {},
  // Socket connection state
  connected: false,
});

/**
 * Map pipeline/kind names to modality keys
 */
const kindToModality = (kind) => {
  if (!kind) return null;
  const k = kind.toLowerCase();
  if (k.includes('image') || k.includes('flux') || k.includes('sdxl')) return 'image';
  if (k.includes('video') || k.includes('wan') || k.includes('ltx') || k.includes('i2v') || k.includes('minimax') || k.includes('h3')) return 'video';
  if (k.includes('audio') || k.includes('music') || k.includes('voice') || k.includes('tts') || k.includes('kokoro') || k.includes('qwen3-tts')) return 'audio';
  if (k.includes('text') || k.includes('llm') || k.includes('chat')) return 'text';
  if (k.includes('3d') || k.includes('game') || k.includes('scene')) return '3d';
  return null;
};

/**
 * Initialize and connect to the generation Socket.IO namespace.
 * Safe to call multiple times - will reuse existing connection.
 */
export const ensureGenerationSocket = () => {
  if (genSocket && genSocket.connected) {
    return genSocket;
  }

  if (genSocket) {
    // Socket exists but not connected - try to reconnect
    try {
      if (!isWeb) genSocket.connect();
    } catch (e) {
      console.warn('[generationStore] Reconnect failed:', e);
    }
    return genSocket;
  }

  // Create new socket
  genSocket = io(WS_GEN, socketOpts);

  genSocket.on('connect', () => {
    state.connected = true;
  });

  genSocket.on('disconnect', () => {
    state.connected = false;
  });

  genSocket.on('gen_started', ({ generation_id, kind, meta }) => {
    const modality = kindToModality(kind) || meta?.modality;
    if (modality && state[modality]) {
      state._idToModality[generation_id] = modality;
      Object.assign(state[modality], {
        id: generation_id,
        active: true,
        error: null,
        stage: 'starting',
        pct: 0,
        blocked: false,
      });
    }
  });

  genSocket.on('gen_progress', ({ generation_id, stage, step, total, pct }) => {
    const modality = state._idToModality[generation_id];
    if (!modality || !state[modality]) return;

    const gen = state[modality];
    // Only update if this is the current generation
    if (gen.id && generation_id && gen.id !== generation_id) return;

    gen.stage = stage || gen.stage;
    if (typeof pct === 'number') {
      gen.pct = Math.max(gen.pct, pct);
    } else if (total) {
      gen.pct = Math.max(gen.pct, (Number(step) / Number(total)) * 100);
    }
  });

  genSocket.on('gen_finished', ({ generation_id }) => {
    const modality = state._idToModality[generation_id];
    if (!modality || !state[modality]) return;

    const gen = state[modality];
    if (gen.id && generation_id && gen.id !== generation_id) return;

    gen.pct = 100;
    gen.stage = 'finished';
    gen.active = false;

    // Release global lock
    releaseGlobalLock(modality);

    // Clean up mapping after a delay to allow final UI update
    setTimeout(() => {
      delete state._idToModality[generation_id];
    }, 1000);
  });

  genSocket.on('inference_queue', ({ path, stage }) => {
    const modality = path?.split('/')[1];
    const job = state[modality];
    if (!job?.active || job.id || stage === 'finished') return;
    job.stage = stage === 'queued' ? 'queued' : 'loading';
  });

  genSocket.on('gen_error', ({ generation_id, error }) => {
    const modality = state._idToModality[generation_id];
    if (!modality || !state[modality]) return;

    const gen = state[modality];
    if (gen.id && generation_id && gen.id !== generation_id) return;

    gen.error = userFacingError(error);
    gen.stage = 'error';
    gen.active = false;

    // Release global lock
    releaseGlobalLock(modality);

    // Clean up mapping
    setTimeout(() => {
      delete state._idToModality[generation_id];
    }, 1000);
  });

  genSocket.on('connect_error', (e) => {
    console.warn('[generationStore] connect_error:', e?.message || e);
  });

  return genSocket;
};

/**
 * Check if a generation can be started (global lock not held)
 */
export const canStartGeneration = () => {
  return !['image', 'video', 'audio', 'text', '3d'].some(key => state[key].active);
};

/**
 * Get info about the current locked generation
 */
export const getLockedGeneration = () => {
  if (!state.globalLock.isLocked) return null;
  return {
    modality: state.globalLock.lockedBy,
    startedAt: state.globalLock.startedAt,
    elapsed: Date.now() - state.globalLock.startedAt,
  };
};

/**
 * Start tracking a new generation for a specific modality.
 * Call this before making the HTTP request.
 * The coordinator serializes device use; concurrent modalities are tracked while queued.
 */
export const startGeneration = (modality, generationId = null) => {
  if (!state[modality]) return false;

  // The server owns scheduling. A different modality may wait in its queue;
  // rejecting tracking here left that request running with no visible progress.
  const waiting = Object.values(state).some(job => job?.active);
  // Acquire global lock
  state.globalLock.isLocked = true;
  state.globalLock.lockedBy = modality;
  state.globalLock.startedAt = Date.now();

  // Reset state for new generation
  Object.assign(state[modality], {
    id: generationId,
    startedAt: Date.now(),
    active: true,
    error: null,
    stage: waiting ? 'queued' : 'starting',
    pct: 0,
    blocked: false,
  });

  if (generationId) {
    state._idToModality[generationId] = modality;
  }

  // Ensure socket is connected
  ensureGenerationSocket();
  return true;
};

/**
 * A generation of `modality` as its history knows it from the moment it is asked for (stores/taskJournal.js).
 * The view calls `delivered()` once the result is in its history and `settle()` when the request has ended; what
 * ended without a result stays in the history, failed (with this modality's error) or waiting to be tried again.
 */
export const beginGenerationTask = (modality, prompt) => {
  const task = requestTask(modality, prompt);
  return {
    ...task,
    settle: () => {
      // A request held back by a model still to download is not generating anything: left marked as active, the
      // modality could not be asked again once the model was there.
      if (task.settle(state[modality]?.error) === 'held' && state[modality]?.active) stopGeneration(modality);
    },
  };
};

/**
 * Release the global generation lock
 */
const releaseGlobalLock = (modality = null) => {
  // Completing one queued modality must not mark another running task idle.
  const active = ['image', 'video', 'audio', 'text', '3d'].find(key => state[key].active);
  state.globalLock.isLocked = Boolean(active);
  state.globalLock.lockedBy = active || null;
  state.globalLock.startedAt = active ? state[active].startedAt || Date.now() : null;
};

/**
 * Manually register a generation ID to a modality.
 * Useful when the ID is received from HTTP response.
 */
export const registerGeneration = (modality, generationId) => {
  if (!state[modality] || !generationId) return;

  state[modality].id = generationId;
  state._idToModality[generationId] = modality;
};

/**
 * Clear error state for a modality.
 */
export const clearError = (modality) => {
  if (state[modality]) {
    state[modality].error = null;
  }
};

/**
 * Set error state for a modality (e.g., HTTP errors).
 * Automatically formats HTTP errors with user-friendly messages.
 */
export const setError = (modality, error, statusCode = null) => {
  if (state[modality]) {
    // Extract status code from error message if not provided
    let finalError = error;
    if (!statusCode && typeof error === 'string') {
      const match = error.match(/\((\d{3})\)$/);
      if (match) {
        statusCode = parseInt(match[1], 10);
      }
    }

    // Format with user-friendly message if we have a status code
    if (statusCode) {
      finalError = getHttpErrorMessage(statusCode, error);
    }

    state[modality].error = userFacingError(finalError);
    state[modality].stage = 'error';
    state[modality].active = false;
    releaseGlobalLock(modality);
  }
};

/**
 * Stop an active generation (e.g., on request failure).
 */
export const stopGeneration = (modality) => {
  if (state[modality]) {
    state[modality].active = false;
    releaseGlobalLock(modality);
  }
};

/**
 * Mark generation as blocked (e.g., missing downloads).
 */
export const setBlocked = (modality, blocked = true) => {
  if (state[modality]) {
    state[modality].blocked = blocked;
  }
};

/**
 * Reset generation state for a modality.
 */
export const resetGeneration = (modality) => {
  if (state[modality]) {
    const oldId = state[modality].id;
    Object.assign(state[modality], {
      active: false,
      id: null,
      pct: 0,
      stage: 'idle',
      error: null,
      blocked: false,
    });
    if (oldId) {
      delete state._idToModality[oldId];
    }
    releaseGlobalLock(modality);
  }
};

/**
 * Force release the global lock (for error recovery)
 */
export const forceReleaseLock = () => {
  console.warn(`[generationStore] Force releasing global lock (was: ${state.globalLock.lockedBy})`);
  state.globalLock.isLocked = false;
  state.globalLock.lockedBy = null;
  state.globalLock.startedAt = null;
};

/**
 * Get the generation state for a specific modality.
 */
export const getGeneration = (modality) => {
  return state[modality] || null;
};

/**
 * Disconnect the socket (call on app shutdown if needed).
 */
export const disconnectSocket = () => {
  if (genSocket) {
    try {
      genSocket.disconnect();
    } catch (e) {
      console.warn('[generationStore] Disconnect error:', e);
    }
    genSocket = null;
    state.connected = false;
  }
};

export const generationStore = {
  state: readonly(state),
  ensureGenerationSocket,
  canStartGeneration,
  getLockedGeneration,
  startGeneration,
  registerGeneration,
  clearError,
  setError,
  setBlocked,
  stopGeneration,
  resetGeneration,
  forceReleaseLock,
  getGeneration,
  disconnectSocket,
};

export default generationStore;
