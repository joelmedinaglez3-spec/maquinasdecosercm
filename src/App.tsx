import { useCallback, useEffect, useState } from 'react';
import { AdminLoginGate } from './components/admin/AdminLoginGate';
import { AdminPortal } from './components/admin/AdminPortal';
import { BlogOffersView } from './components/blog/BlogOffersView';
import { ClientPortal } from './components/client/ClientPortal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingPage } from './components/LandingPage';
import { OfflineIndicator } from './components/PWAInstallButton';

type PortalView = 'landing' | 'admin' | 'client' | 'blog';

function getRouteFromUrl(): { view: PortalView; sid: string | null; token: string | null } {
  if (typeof window === 'undefined') return { view: 'landing', sid: null, token: null };
  const params = new URLSearchParams(window.location.search);
  const portalParam = params.get('portal');
  const sid = params.get('sid');
  const token = params.get('token');
  if (portalParam === 'blog-ofertas' || portalParam === 'blog' || portalParam === 'ofertas') {
    return { view: 'blog', sid: null, token: null };
  }
  if (portalParam === 'clientes' || portalParam === 'cliente' || window.location.hash === '#/portal-clientes') {
    return { view: 'client', sid, token };
  }
  if (portalParam === 'tecnico' || portalParam === 'admin') {
    return { view: 'admin', sid: null, token: null };
  }
  return { view: 'landing', sid: null, token: null };
}

function buildPortalUrl(target: PortalView): string {
  const url = new URL(window.location.href);
  if (target === 'client') {
    url.searchParams.set('portal', 'clientes');
    url.searchParams.delete('tab');
  } else if (target === 'admin') {
    url.searchParams.set('portal', 'tecnico');
    url.searchParams.delete('tab');
  } else if (target === 'blog') {
    url.searchParams.set('portal', 'blog-ofertas');
    url.searchParams.delete('tab');
    url.searchParams.delete('sid');
    url.searchParams.delete('token');
  } else {
    url.searchParams.delete('portal');
    url.searchParams.delete('tab');
    url.searchParams.delete('sid');
    url.searchParams.delete('token');
    url.searchParams.delete('service');
  }
  return url.toString();
}

export default function App() {
  const initialRoute = getRouteFromUrl();
  const [view, setView] = useState<PortalView>(initialRoute.view);
  const [qrServiceId] = useState<string | null>(initialRoute.sid);
  const [qrToken] = useState<string | null>(initialRoute.token);
  const [blogEntrySource, setBlogEntrySource] = useState<'landing' | 'client_portal' | 'blog'>(
    initialRoute.view === 'blog' ? 'blog' : 'landing',
  );

  // Admin server Bearer token held strictly in memory (never localStorage)
  const [adminBearerToken, setAdminBearerToken] = useState<string | null>(null);
  const [adminUsername, setAdminUsername] = useState<string>('');

  // Ensure initial history entry carries state so browser Back steps cleanly inside the SPA
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!window.history.state || !window.history.state.cmView) {
      window.history.replaceState({ cmView: initialRoute.view }, '', window.location.href);
    }

    const handlePopState = (event: PopStateEvent) => {
      if (event.state && typeof event.state.cmView === 'string') {
        setView(event.state.cmView as PortalView);
      } else {
        setView(getRouteFromUrl().view);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigateTo = useCallback(
    (target: PortalView, opts?: { replace?: boolean; blogSource?: 'landing' | 'client_portal' | 'blog' }) => {
      if (target === 'blog' && opts?.blogSource) {
        setBlogEntrySource(opts.blogSource);
      }
      setView(target);
      if (typeof window !== 'undefined') {
        const nextUrl = buildPortalUrl(target);
        const stateObj = { cmView: target };
        if (opts?.replace) {
          window.history.replaceState(stateObj, '', nextUrl);
        } else if (window.location.href !== nextUrl || window.history.state?.cmView !== target) {
          window.history.pushState(stateObj, '', nextUrl);
        }
      }
    },
    [],
  );

  const handleStepBack = useCallback(
    (fallbackTarget: PortalView = 'landing') => {
      if (typeof window !== 'undefined' && window.history.length > 1 && window.history.state?.cmView !== 'landing') {
        window.history.back();
        return;
      }
      navigateTo(fallbackTarget, { replace: true });
    },
    [navigateTo],
  );

  const isLightView = view === 'admin';

  return (
    <ErrorBoundary>
      <div className="min-h-screen flex flex-col">
        <OfflineIndicator />

        <div className="flex-1 flex flex-col">
          {view === 'landing' ? (
            <LandingPage
              onOpenAdmin={() => navigateTo('admin')}
              onOpenClient={() => navigateTo('client')}
              onOpenBlog={() => navigateTo('blog', { blogSource: 'landing' })}
            />
          ) : view === 'blog' ? (
            <BlogOffersView
              entrySource={blogEntrySource}
              onBack={() => handleStepBack(blogEntrySource === 'client_portal' ? 'client' : 'landing')}
            />
          ) : view === 'client' ? (
            <ClientPortal
              qrServiceId={qrServiceId}
              qrToken={qrToken}
              onBackHome={() => handleStepBack('landing')}
              onOpenBlog={() => navigateTo('blog', { blogSource: 'client_portal' })}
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
              onBack={() => handleStepBack('landing')}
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

