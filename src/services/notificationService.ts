const DB_NAME = 'talleres_medina_audio_db';
const STORE_NAME = 'audio_prefs';
const PREF_KEY = 'notification_sound';

export interface NotificationPrefs {
  enabled: boolean;
  soundName: string;
}

const PREFS_STORAGE_KEY = 'tm_cm_notif_prefs';

export function loadNotificationPrefs(): NotificationPrefs {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw) as NotificationPrefs;
    }
  } catch {
    // Ignore
  }
  return { enabled: true, soundName: 'Tono Clásico Taller' };
}

export function saveNotificationPrefs(prefs: NotificationPrefs): void {
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore
  }
}

function openAudioDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveCustomNotificationSound(file: File): Promise<string> {
  const db = await openAudioDb();
  const buffer = await file.arrayBuffer();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put({ buffer, type: file.type, name: file.name }, PREF_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return file.name;
}

export async function clearCustomNotificationSound(): Promise<void> {
  const db = await openAudioDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(PREF_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function getCustomSoundBlob(): Promise<Blob | null> {
  try {
    const db = await openAudioDb();
    const record = await new Promise<{ buffer: ArrayBuffer; type: string } | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(PREF_KEY);
      req.onsuccess = () => resolve(req.result as { buffer: ArrayBuffer; type: string } | undefined);
      req.onerror = () => reject(req.error);
    });
    if (!record) return null;
    return new Blob([record.buffer], { type: record.type || 'audio/mpeg' });
  } catch {
    return null;
  }
}

export async function playNotificationSound(): Promise<void> {
  const customBlob = await getCustomSoundBlob();
  if (customBlob) {
    const url = URL.createObjectURL(customBlob);
    const audio = new Audio(url);
    audio.onended = () => URL.revokeObjectURL(url);
    await audio.play().catch(() => {});
    return;
  }

  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(988, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.14, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  } catch {
    // Audio playback blocked before interaction
  }
}

export async function requestDeviceNotificationPermission(): Promise<NotificationPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'denied';
  }
  return Notification.requestPermission();
}

export async function triggerDeviceNotification(title: string, body: string): Promise<boolean> {
  const prefs = loadNotificationPrefs();
  if (!prefs.enabled) return false;

  await playNotificationSound();

  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: 'talleres-medina-cm',
        });
        return true;
      }
    }
    new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
    });
    return true;
  } catch {
    return false;
  }
}
