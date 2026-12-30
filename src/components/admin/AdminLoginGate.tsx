import React, { useCallback, useEffect, useState } from 'react';
import { signInWithPopup, signOut } from 'firebase/auth';
import { ArrowLeft, KeyRound, Lock, RefreshCw, ShieldCheck } from 'lucide-react';
import { ADMIN_EMAIL, auth, googleProvider } from '../../firebase';

interface AdminLoginGateProps {
  onBearerToken: (token: string, username: string) => void;
  onBack: () => void;
}

const LEGACY_LOCAL_ADMIN_KEY = 'cm_local_admin_cred_v1';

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
  const [authMode, setAuthMode] = useState<'loading' | 'unclaimed' | 'login' | 'unavailable'>('loading');
  const [statusDetail, setStatusDetail] = useState<string | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const checkServerStatus = useCallback(async (allowSwCleanup: boolean) => {
    setAuthMode('loading');
    setError(null);
    setStatusDetail(null);

    const attempt = async (): Promise<{ ok: boolean; mode?: 'env' | 'claimed' | 'unclaimed'; reason: string }> => {
      try {
        const res = await fetch(`/api/admin/auth/status?t=${Date.now()}`, {
          cache: 'no-store',
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
        });
        const contentType = res.headers.get('content-type') || 'desconocido';
        const data = await readJsonSafe<{ mode?: 'env' | 'claimed' | 'unclaimed' }>(res);
        if (!res.ok) {
          return { ok: false, reason: `HTTP ${res.status}` };
        }
        if (!data) {
          return { ok: false, reason: `Respuesta no válida (${contentType})` };
        }
        return { ok: true, mode: data.mode, reason: '' };
      } catch (err) {
        return { ok: false, reason: err instanceof Error ? err.message : 'Error de red' };
      }
    };

    let result = await attempt();
    if (!result.ok && allowSwCleanup) {
      await unregisterStaleServiceWorkers();
      await new Promise((r) => setTimeout(r, 400));
      result = await attempt();
    }

    if (!result.ok) {
      setAuthMode('unavailable');
      setStatusDetail(result.reason);
      setError('El servidor de autenticación no está disponible en esta dirección.');
      return;
    }

    setAuthMode(result.mode === 'unclaimed' ? 'unclaimed' : 'login');
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(LEGACY_LOCAL_ADMIN_KEY);
      } catch {
        // Ignore storage errors
      }
    }
    void checkServerStatus(true);
  }, [checkServerStatus]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanUser = username.trim();
    if (!cleanUser || !password) return;
    setSubmitting(true);

    try {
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
          setAuthMode('unavailable');
          setStatusDetail(`HTTP ${res.status} (sin JSON)`);
          setError('El servidor de autenticación no respondió correctamente.');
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
        setAuthMode('unavailable');
        setStatusDetail(`HTTP ${res.status} (sin JSON)`);
        setError('El servidor de autenticación no respondió correctamente.');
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
      setError('No se pudo conectar con el servidor de autenticación. Verifica tu conexión e intenta de nuevo.');
    } finally {
      setSubmitting(false);
    }
  };

  // Owner-only fallback strictly locked to ADMIN_EMAIL (joelmedinaglez3@gmail.com)
  const handleOwnerGoogleVerify = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const email = cred.user.email?.toLowerCase() || '';
      if (!cred.user.emailVerified || email !== ADMIN_EMAIL.toLowerCase()) {
        await signOut(auth);
        setError(`Acceso denegado. Solo la cuenta propietaria (${ADMIN_EMAIL}) puede ingresar.`);
        return;
      }
      const idToken = await cred.user.getIdToken();
      onBearerToken(idToken, cred.user.email || ADMIN_EMAIL);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la verificación del propietario.');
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
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 space-y-1">
            <p>{error}</p>
            {statusDetail && <p className="text-xs font-mono text-red-600/80">Detalle: {statusDetail}</p>}
          </div>
        )}

        {authMode === 'loading' ? (
          <p className="text-sm text-neutral-500">Verificando configuración de seguridad...</p>
        ) : authMode === 'unavailable' ? (
          <div className="space-y-3">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleOwnerGoogleVerify()}
              className="w-full flex items-center justify-center gap-2 rounded-lg bg-neutral-950 px-4 py-2.5 text-sm font-semibold text-white hover:bg-neutral-800 disabled:opacity-50 transition-colors"
            >
              <ShieldCheck className="w-4 h-4" />
              {submitting ? 'Verificando propietario...' : 'Entrar como propietario autorizado'}
            </button>
            <p className="text-[11px] text-center text-neutral-500">
              Solo la cuenta verificada <span className="font-mono">{ADMIN_EMAIL}</span> puede desbloquear este acceso. Nadie más puede entrar ni reclamar usuario.
            </p>
            <button
              type="button"
              onClick={() => void checkServerStatus(true)}
              className="w-full flex items-center justify-center gap-2 rounded-lg border border-neutral-300 px-4 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reintentar conexión con servidor
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleLoginSubmit(e)} className="space-y-4">
            {authMode === 'unclaimed' && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                Configuración única inicial: crea tu usuario y contraseña de acceso al Portal Técnico. Una vez guardada, nadie más podrá reclamar acceso.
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
