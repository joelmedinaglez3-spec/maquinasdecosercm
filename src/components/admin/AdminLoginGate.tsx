import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, Lock } from 'lucide-react';

interface AdminLoginGateProps {
  onBearerToken: (token: string, username: string) => void;
  onBack: () => void;
}

interface LocalAdminCredential {
  username: string;
  salt: string;
  hash: string;
  createdAt: string;
}

interface LocalAttemptState {
  count: number;
  resetAt: number;
}

const LOCAL_ADMIN_KEY = 'cm_local_admin_cred_v1';
const LOCAL_ATTEMPTS_KEY = 'cm_local_admin_attempts_v1';
const MAX_LOCAL_ATTEMPTS = 5;
const LOCAL_LOCKOUT_MS = 5 * 60 * 1000;

function loadLocalAdmin(): LocalAdminCredential | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_ADMIN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalAdminCredential>;
    if (
      typeof parsed.username === 'string' &&
      typeof parsed.salt === 'string' &&
      typeof parsed.hash === 'string'
    ) {
      return parsed as LocalAdminCredential;
    }
  } catch {
    // Ignore invalid stored credential
  }
  return null;
}

function saveLocalAdmin(cred: LocalAdminCredential): void {
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(LOCAL_ADMIN_KEY, JSON.stringify(cred));
  }
}

function getLocalAttempts(): LocalAttemptState {
  if (typeof window === 'undefined') return { count: 0, resetAt: 0 };
  try {
    const raw = window.localStorage.getItem(LOCAL_ATTEMPTS_KEY);
    if (!raw) return { count: 0, resetAt: 0 };
    const parsed = JSON.parse(raw) as LocalAttemptState;
    if (typeof parsed.count === 'number' && typeof parsed.resetAt === 'number') {
      if (Date.now() > parsed.resetAt) {
        window.localStorage.removeItem(LOCAL_ATTEMPTS_KEY);
        return { count: 0, resetAt: 0 };
      }
      return parsed;
    }
  } catch {
    // Ignore parse error
  }
  return { count: 0, resetAt: 0 };
}

function recordLocalFailure(): void {
  if (typeof window === 'undefined') return;
  const current = getLocalAttempts();
  const next: LocalAttemptState = {
    count: current.count + 1,
    resetAt: current.resetAt > Date.now() ? current.resetAt : Date.now() + LOCAL_LOCKOUT_MS,
  };
  window.localStorage.setItem(LOCAL_ATTEMPTS_KEY, JSON.stringify(next));
}

function clearLocalFailures(): void {
  if (typeof window !== 'undefined') {
    window.localStorage.removeItem(LOCAL_ATTEMPTS_KEY);
  }
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function generateSalt(): string {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const arr = new Uint8Array(16);
    crypto.getRandomValues(arr);
    return toHex(arr);
  }
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
}

async function hashPasswordLocal(password: string, salt: string): Promise<string> {
  const enc = new TextEncoder();
  const data = enc.encode(`${salt}:${password}`);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', data);
    return toHex(new Uint8Array(digest));
  }
  // Minimal deterministic fallback for insecure HTTP contexts without crypto.subtle
  let h = 2166136261;
  for (let i = 0; i < data.length; i += 1) {
    h ^= data[i];
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

async function readJsonSafe<T>(res: Response): Promise<T | null> {
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) return null;
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function unregisterStaleServiceWorkers(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map((r) => r.unregister()));
  } catch {
    // Ignore SW unregister errors
  }
}

export const AdminLoginGate: React.FC<AdminLoginGateProps> = ({
  onBearerToken,
  onBack,
}) => {
  const [backendMode, setBackendMode] = useState<'checking' | 'server' | 'local'>('checking');
  const [authMode, setAuthMode] = useState<'unclaimed' | 'login'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const detectAuthBackend = useCallback(async () => {
    setBackendMode('checking');
    setError(null);

    const probe = async (): Promise<{ ok: boolean; mode?: 'env' | 'claimed' | 'unclaimed' }> => {
      try {
        const res = await fetch(`/api/admin/auth/status?t=${Date.now()}`, {
          cache: 'no-store',
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) return { ok: false };
        const data = await readJsonSafe<{ mode?: 'env' | 'claimed' | 'unclaimed' }>(res);
        if (!data) return { ok: false };
        return { ok: true, mode: data.mode };
      } catch {
        return { ok: false };
      }
    };

    let result = await probe();
    if (!result.ok) {
      await unregisterStaleServiceWorkers();
      result = await probe();
    }

    if (result.ok) {
      setBackendMode('server');
      setAuthMode(result.mode === 'unclaimed' ? 'unclaimed' : 'login');
    } else {
      // Static/offline deployment without Express /api/* backend: use local salted SHA-256 lock on this device
      setBackendMode('local');
      setAuthMode(loadLocalAdmin() ? 'login' : 'unclaimed');
    }
  }, []);

  useEffect(() => {
    void detectAuthBackend();
  }, [detectAuthBackend]);

  const handleLocalSubmit = async (cleanUser: string): Promise<void> => {
    const existing = loadLocalAdmin();

    if (!existing) {
      if (authMode !== 'unclaimed') {
        setAuthMode('unclaimed');
        setError('Configura primero tu usuario y contraseña para proteger el portal en este dispositivo.');
        return;
      }
      if (cleanUser.length < 3 || password.length < 6) {
        setError('Usuario (mín. 3 caracteres) y contraseña (mín. 6 caracteres) inválidos.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Las contraseñas no coinciden.');
        return;
      }
      const salt = generateSalt();
      const hash = await hashPasswordLocal(password, salt);
      saveLocalAdmin({
        username: cleanUser,
        salt,
        hash,
        createdAt: new Date().toISOString(),
      });
      clearLocalFailures();
      onBearerToken(`local.${generateSalt()}`, cleanUser);
      return;
    }

    const attempts = getLocalAttempts();
    if (attempts.count >= MAX_LOCAL_ATTEMPTS) {
      setError('Demasiados intentos fallidos. Espera 5 minutos antes de intentar de nuevo.');
      return;
    }

    const candidateHash = await hashPasswordLocal(password, existing.salt);
    if (cleanUser === existing.username && candidateHash === existing.hash) {
      clearLocalFailures();
      onBearerToken(`local.${generateSalt()}`, existing.username);
    } else {
      recordLocalFailure();
      setError('Usuario o contraseña incorrectos.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanUser = username.trim();
    if (!cleanUser || !password) return;
    setSubmitting(true);

    try {
      if (backendMode === 'local') {
        await handleLocalSubmit(cleanUser);
        return;
      }

      if (authMode === 'unclaimed') {
        if (password !== confirmPassword) {
          setError('Las contraseñas no coinciden.');
          return;
        }
        const res = await fetch('/api/admin/auth/claim', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ username: cleanUser, password }),
        });
        const data = await readJsonSafe<{ ok?: boolean; token?: string; username?: string; error?: string }>(res);
        if (!data) {
          setBackendMode('local');
          await handleLocalSubmit(cleanUser);
          return;
        }
        if (res.status === 409 || res.status === 403) {
          setAuthMode('login');
          setConfirmPassword('');
          setError(data.error || 'El acceso administrativo ya está bloqueado con una cuenta existente.');
          return;
        }
        if (!res.ok || !data.token) {
          setError(data.error || 'No se pudo configurar la credencial.');
          return;
        }
        // Store matching salted hash locally only if user later opens offline
        const salt = generateSalt();
        const hash = await hashPasswordLocal(password, salt);
        saveLocalAdmin({ username: cleanUser, salt, hash, createdAt: new Date().toISOString() });
        onBearerToken(data.token, data.username || cleanUser);
        return;
      }

      const res = await fetch('/api/admin/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ username: cleanUser, password }),
      });
      const data = await readJsonSafe<{ ok?: boolean; token?: string; username?: string; error?: string }>(res);
      if (!data) {
        setBackendMode('local');
        await handleLocalSubmit(cleanUser);
        return;
      }
      if (res.status === 412) {
        setAuthMode('unclaimed');
        setError('Aún no se ha configurado la contraseña administrativa inicial.');
        return;
      }
      if (!res.ok || !data.token) {
        setError(data.error || 'Usuario o contraseña incorrectos.');
        return;
      }
      onBearerToken(data.token, data.username || cleanUser);
    } catch {
      setBackendMode('local');
      await handleLocalSubmit(cleanUser);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-neutral-900 flex flex-col justify-center items-center p-6">
      <div className="w-full max-w-md bg-white border border-neutral-200 rounded-2xl p-8 space-y-6 shadow-sm">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-600 hover:text-neutral-900"
          >
            <ArrowLeft className="w-4 h-4" />
            Volver al inicio
          </button>
          <span className="text-xs font-semibold text-neutral-500">Talleres Medina CM</span>
        </div>

        <div className="space-y-1.5">
          <div className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-neutral-900 text-white mb-2">
            <Lock className="w-5 h-5" />
          </div>
          <h1 className="font-display text-2xl font-bold text-neutral-950">Mi Portal Técnico</h1>
          <p className="text-sm text-neutral-600">
            Acceso privado exclusivo para el administrador técnico del taller.
          </p>
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
        )}

        {backendMode === 'checking' ? (
          <p className="text-sm text-neutral-500">Verificando configuración de seguridad...</p>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {backendMode === 'local' && (
              <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-xs text-neutral-700">
                Modo local en este dispositivo: tu usuario, contraseña cifrada y datos de clientes se guardan exclusivamente en este navegador.
              </div>
            )}

            {authMode === 'unclaimed' && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                Configuración única inicial: crea tu usuario y contraseña de acceso al Portal Técnico. Una vez guardada, nadie más podrá registrar otro usuario aquí.
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-neutral-800 mb-1">Usuario técnico</label>
              <input
                type="text"
                required
                minLength={3}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Ej. admin.medina"
                className="w-full rounded-lg border border-neutral-300 bg-white px-3.5 py-2.5 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-800 mb-1">Contraseña</label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-lg border border-neutral-300 bg-white px-3.5 py-2.5 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none"
              />
            </div>

            {authMode === 'unclaimed' && (
              <div>
                <label className="block text-xs font-semibold text-neutral-800 mb-1">Confirmar contraseña</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-neutral-300 bg-white px-3.5 py-2.5 text-sm text-neutral-900 focus:border-neutral-900 focus:outline-none"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full flex items-center justify-center gap-2 rounded-lg bg-neutral-950 px-4 py-2.5 text-sm font-semibold text-white hover:bg-neutral-800 disabled:opacity-50 transition-colors"
            >
              <KeyRound className="w-4 h-4" />
              {submitting
                ? 'Validando...'
                : authMode === 'unclaimed'
                  ? 'Guardar acceso y entrar'
                  : 'Iniciar sesión técnica'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
