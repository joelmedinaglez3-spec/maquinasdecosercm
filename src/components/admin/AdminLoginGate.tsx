import React, { useEffect, useState } from 'react';
import { signInWithPopup, signOut, User } from 'firebase/auth';
import { ArrowLeft, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { ADMIN_EMAIL, auth, googleProvider } from '../../firebase';

interface AdminLoginGateProps {
  firebaseUser: User | null;
  bearerToken: string | null;
  onBearerToken: (token: string, username: string) => void;
  onBack: () => void;
}

export const AdminLoginGate: React.FC<AdminLoginGateProps> = ({
  firebaseUser,
  bearerToken,
  onBearerToken,
  onBack,
}) => {
  const [authMode, setAuthMode] = useState<'loading' | 'unclaimed' | 'login'>('loading');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/admin/auth/status')
      .then((res) => res.json())
      .then((data: { mode?: string }) => {
        if (!active) return;
        setAuthMode(data.mode === 'unclaimed' ? 'unclaimed' : 'login');
      })
      .catch(() => {
        if (active) setAuthMode('login');
      });
    return () => {
      active = false;
    };
  }, []);

  const handleServerLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (authMode === 'unclaimed') {
        if (password !== confirmPassword) {
          setError('Las contraseñas no coinciden.');
          setSubmitting(false);
          return;
        }
        const res = await fetch('/api/admin/auth/claim', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password }),
        });
        const data = (await res.json()) as { ok?: boolean; token?: string; username?: string; error?: string };
        if (!res.ok || !data.token) {
          setError(data.error || 'No se pudo configurar la credencial.');
        } else {
          onBearerToken(data.token, data.username || username);
        }
      } else {
        const res = await fetch('/api/admin/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password }),
        });
        const data = (await res.json()) as { ok?: boolean; token?: string; username?: string; error?: string };
        if (!res.ok || !data.token) {
          setError(data.error || 'Usuario o contraseña incorrectos.');
        } else {
          onBearerToken(data.token, data.username || username);
        }
      }
    } catch {
      setError('Error de conexión con el servidor de autenticación.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleAdminSignIn = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      if (cred.user.email?.toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
        await signOut(auth);
        setError(`Esta cuenta (${cred.user.email}) no tiene privilegios de administrador técnico.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la verificación con Google.');
    } finally {
      setSubmitting(false);
    }
  };

  const isFirebaseAdmin =
    firebaseUser !== null &&
    firebaseUser.emailVerified &&
    firebaseUser.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase();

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

        {/* Step 1: Server Username & Password Gate */}
        {!bearerToken ? (
          authMode === 'loading' ? (
            <p className="text-sm text-neutral-500">Verificando configuración de seguridad...</p>
          ) : (
            <form onSubmit={(e) => void handleServerLogin(e)} className="space-y-4">
              {authMode === 'unclaimed' && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  Primera configuración: crea tu usuario y contraseña de acceso al Portal Técnico. Se almacenarán cifrados en el servidor.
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
          )
        ) : (
          /* Step 2: Verify Google Identity for Firestore Security Rules */
          <div className="space-y-4">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900">
              Credencial del servidor verificada correctamente.
            </div>
            {!isFirebaseAdmin && (
              <div className="space-y-3">
                <p className="text-sm text-neutral-700">
                  Para habilitar las operaciones protegidas en la base de datos en tiempo real, confirma tu cuenta autorizada de Firebase (<span className="font-mono text-xs">{ADMIN_EMAIL}</span>).
                </p>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleGoogleAdminSignIn()}
                  className="w-full flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 transition-colors"
                >
                  <ShieldCheck className="w-4 h-4" />
                  {submitting ? 'Conectando...' : 'Verificar cuenta administradora con Google'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
