import React, { useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, Lock } from 'lucide-react';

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

export const AdminLoginGate: React.FC<AdminLoginGateProps> = ({
  onBearerToken,
  onBack,
}) => {
  const [authMode, setAuthMode] = useState<'loading' | 'unclaimed' | 'login' | 'unavailable'>('loading');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    // Ensure no legacy per-device admin credential can bypass server verification
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(LEGACY_LOCAL_ADMIN_KEY);
      } catch {
        // Ignore storage errors
      }
    }

    let active = true;
    fetch('/api/admin/auth/status', { cache: 'no-store' })
      .then(async (res) => {
        const data = await readJsonSafe<{ mode?: string }>(res);
        if (!active) return;
        if (!res.ok || !data) {
          setAuthMode('unavailable');
          setError('El servidor de autenticación no está disponible. Por seguridad, el acceso técnico está bloqueado.');
          return;
        }
        setAuthMode(data.mode === 'unclaimed' ? 'unclaimed' : 'login');
      })
      .catch(() => {
        if (!active) return;
        setAuthMode('unavailable');
        setError('Sin conexión con el servidor de autenticación. Por seguridad, el acceso técnico está bloqueado.');
      });
    return () => {
      active = false;
    };
  }, []);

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
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: cleanUser, password }),
        });
        const data = await readJsonSafe<{ ok?: boolean; token?: string; username?: string; error?: string }>(res);
        if (!data) {
          setAuthMode('unavailable');
          setError('El servidor de autenticación no respondió correctamente. Intenta recargar la página.');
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
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: cleanUser, password }),
      });
      const data = await readJsonSafe<{ ok?: boolean; token?: string; username?: string; error?: string }>(res);
      if (!data) {
        setAuthMode('unavailable');
        setError('El servidor de autenticación no respondió correctamente. Intenta recargar la página.');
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

        {authMode === 'loading' ? (
          <p className="text-sm text-neutral-500">Verificando configuración de seguridad...</p>
        ) : authMode === 'unavailable' ? (
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="w-full rounded-lg bg-neutral-950 px-4 py-2.5 text-sm font-semibold text-white hover:bg-neutral-800 transition-colors"
          >
            Reintentar conexión segura
          </button>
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
