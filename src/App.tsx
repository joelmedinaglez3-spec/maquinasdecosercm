import { useState } from 'react';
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

  // Admin server Bearer token held strictly in memory (never localStorage)
  const [adminBearerToken, setAdminBearerToken] = useState<string | null>(null);
  const [adminUsername, setAdminUsername] = useState<string>('');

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

  const isLightView = view === 'admin';

  return (
    <ErrorBoundary>
      <div className="min-h-screen flex flex-col">
        <OfflineIndicator />

        <div className="flex-1 flex flex-col">
          {view === 'landing' ? (
            <LandingPage onOpenAdmin={() => navigateTo('admin')} onOpenClient={() => navigateTo('client')} />
          ) : view === 'client' ? (
            <ClientPortal
              qrServiceId={qrServiceId}
              qrToken={qrToken}
              onBackHome={() => navigateTo('landing')}
            />
          ) : adminBearerToken ? (
            <AdminPortal
              adminUsername={adminUsername}
              adminBearerToken={adminBearerToken}
              onAdminLogout={() => {
                setAdminBearerToken(null);
                setAdminUsername('');
              }}
              onExitToHome={() => navigateTo('landing')}
            />
          ) : (
            <AdminLoginGate
              onBearerToken={(token, username) => {
                setAdminBearerToken(token);
                setAdminUsername(username);
              }}
              onBack={() => navigateTo('landing')}
            />
          )}
        </div>

        <footer
          className={`w-full border-t px-4 py-3 text-center text-xs ${
            isLightView
              ? 'border-neutral-200 bg-white text-neutral-600'
              : 'border-[#D4AF37]/20 bg-[#060608] text-[#B3AA95]'
          }`}
        >
          Sitio creado por <span className="font-semibold">Joel Medina</span> ·{' '}
          <a
            href="mailto:alfredo.megon@gmail.com"
            className={`underline-offset-2 hover:underline ${
              isLightView ? 'text-neutral-800 hover:text-neutral-950' : 'text-[#E5C158] hover:text-[#F3D878]'
            }`}
          >
            alfredo.megon@gmail.com
          </a>
        </footer>
      </div>
    </ErrorBoundary>
  );
}
