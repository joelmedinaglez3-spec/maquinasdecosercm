import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { ADMIN_EMAIL, auth } from './firebase';
import { AdminLoginGate } from './components/admin/AdminLoginGate';
import { AdminPortal } from './components/admin/AdminPortal';
import { ClientPortal } from './components/client/ClientPortal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingPage } from './components/LandingPage';
import { OfflineIndicator } from './components/PWAInstallButton';

type PortalView = 'landing' | 'admin' | 'client';

function getInitialRouteFromUrl(): { view: PortalView; sid: string | null; token: string | null } {
  if (typeof window === 'undefined') return { view: 'landing', sid: null, token: null };
  const params = new URLSearchParams(window.location.search);
  const portalParam = params.get('portal');
  const sid = params.get('sid');
  const token = params.get('token');
  if (portalParam === 'clientes' || portalParam === 'cliente' || window.location.hash === '#/portal-clientes') {
    return { view: 'client', sid, token };
  }
  if (portalParam === 'tecnico' || portalParam === 'admin') {
    return { view: 'admin', sid: null, token: null };
  }
  return { view: 'landing', sid: null, token: null };
}

export default function App() {
  const initialRoute = getInitialRouteFromUrl();
  const [view, setView] = useState<PortalView>(initialRoute.view);
  const [qrServiceId] = useState<string | null>(initialRoute.sid);
  const [qrToken] = useState<string | null>(initialRoute.token);

  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  // Admin server Bearer token held strictly in memory (never localStorage)
  const [adminBearerToken, setAdminBearerToken] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const navigateTo = (target: PortalView) => {
    setView(target);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (target === 'client') {
        url.searchParams.set('portal', 'clientes');
      } else if (target === 'admin') {
        url.searchParams.set('portal', 'tecnico');
      } else {
        url.searchParams.delete('portal');
        url.searchParams.delete('sid');
        url.searchParams.delete('token');
        url.searchParams.delete('service');
      }
      window.history.replaceState({}, '', url.toString());
    }
  };

  const isFirebaseAdmin =
    firebaseUser !== null &&
    firebaseUser.emailVerified &&
    firebaseUser.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase();

  return (
    <ErrorBoundary>
      <OfflineIndicator />

      {!authReady ? (
        <div className="min-h-screen bg-[#060608] text-[#D4AF37] flex items-center justify-center text-sm font-medium">
          Iniciando plataforma Máquinas de Coser CM – Talleres Medina...
        </div>
      ) : view === 'landing' ? (
        <LandingPage onOpenAdmin={() => navigateTo('admin')} onOpenClient={() => navigateTo('client')} />
      ) : view === 'client' ? (
        <ClientPortal
          firebaseUser={firebaseUser}
          qrServiceId={qrServiceId}
          qrToken={qrToken}
          onBackHome={() => navigateTo('landing')}
        />
      ) : adminBearerToken && isFirebaseAdmin && firebaseUser ? (
        <AdminPortal
          firebaseUser={firebaseUser}
          adminBearerToken={adminBearerToken}
          onExitToHome={() => navigateTo('landing')}
        />
      ) : (
        <AdminLoginGate
          firebaseUser={firebaseUser}
          bearerToken={adminBearerToken}
          onBearerToken={(token) => setAdminBearerToken(token)}
          onBack={() => navigateTo('landing')}
        />
      )}
    </ErrorBoundary>
  );
}
