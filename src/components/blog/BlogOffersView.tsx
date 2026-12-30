import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Lock,
  MessageCircle,
  Pause,
  Play,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  collection,
  db,
  doc,
  getLocalMediaUrl,
  limit,
  onSnapshot,
  query,
  where,
} from '../../services/localDb';
import { registerBlogLead } from '../../services/firestoreService';
import { buildWaMeLink, tryNotifyAdminBlogLead } from '../../services/whatsappService';
import {
  BLOG_CATEGORY_LABELS,
  BLOG_FIXED_AUTHOR,
  BlogPost,
  BlogPostCategory,
  WorkshopSettings,
} from '../../types';
import offerReelIndustrial from '../../assets/images/offer_reel_industrial_1798673714231.jpg';
import offerReelService from '../../assets/images/offer_reel_service_1798673714215.jpg';

const BLOG_ACCESS_STORAGE_KEY = 'cm_blog_access_v1';

interface BlogVisitorSession {
  whatsapp: string;
  name?: string;
}

function loadVisitorSession(): BlogVisitorSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(BLOG_ACCESS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BlogVisitorSession>;
    if (typeof parsed.whatsapp === 'string' && parsed.whatsapp.replace(/\D/g, '').length >= 10) {
      return {
        whatsapp: parsed.whatsapp.trim(),
        ...(typeof parsed.name === 'string' && parsed.name.trim() ? { name: parsed.name.trim() } : {}),
      };
    }
  } catch {
    // Ignore corrupt localStorage entry
  }
  return null;
}

function saveVisitorSession(session: BlogVisitorSession): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BLOG_ACCESS_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage error
  }
}

const DEFAULT_SHOWCASE_POSTS: BlogPost[] = [
  {
    id: 'showcase_industrial',
    title: 'Recta Industrial Calibrada y Lista para Taller',
    category: 'equipo_venta',
    offerPrice: 'Consulta disponibilidad',
    description:
      'Equipos revisados y ajustados en banco técnico antes de entregarse. Incluye prueba de costura y asesoría personalizada para tu producción.',
    mediaType: 'photo',
    mediaUrl: offerReelIndustrial,
    active: true,
    sortOrder: 2,
    author: BLOG_FIXED_AUTHOR,
  },
  {
    id: 'showcase_service',
    title: 'Servicio Completo de Mantenimiento Preventivo',
    category: 'servicio_oferta',
    offerPrice: 'Promoción vigente',
    description:
      'Limpieza profunda, lubricación interna, ajuste de tiempo de cangrejo y calibración fina de tensión para máquinas industriales y domésticas.',
    mediaType: 'photo',
    mediaUrl: offerReelService,
    active: true,
    sortOrder: 1,
    author: BLOG_FIXED_AUTHOR,
  },
];

interface ResolvedMediaProps {
  post: BlogPost;
  className?: string;
  controls?: boolean;
  autoPlay?: boolean;
  muted?: boolean;
  loop?: boolean;
  onVideoRef?: (el: HTMLVideoElement | null) => void;
}

const BlogMediaDisplay: React.FC<ResolvedMediaProps> = ({
  post,
  className = 'h-full w-full object-cover',
  controls = false,
  autoPlay = false,
  muted = true,
  loop = true,
  onVideoRef,
}) => {
  const [resolvedUrl, setResolvedUrl] = useState<string>(post.mediaUrl || '');
  const [mediaFailed, setMediaFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setMediaFailed(false);
    if (post.mediaUrl) {
      setResolvedUrl(post.mediaUrl);
      return;
    }
    if (post.mediaStoragePath) {
      getLocalMediaUrl(post.mediaStoragePath)
        .then((url) => {
          if (active && url) setResolvedUrl(url);
        })
        .catch(() => {});
    } else {
      setResolvedUrl('');
    }
    return () => {
      active = false;
    };
  }, [post.mediaUrl, post.mediaStoragePath]);

  if (!resolvedUrl || mediaFailed) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#14141C] to-[#07070A] p-6 text-center">
        <Clapperboard className="h-10 w-10 text-[#D4AF37]/70 mb-3" />
        <p className="font-display text-base font-bold text-[#F3D878]">{post.title}</p>
        <p className="mt-1 text-xs text-[#B3AA95]">{BLOG_FIXED_AUTHOR}</p>
      </div>
    );
  }

  if (post.mediaType === 'video') {
    return (
      <video
        ref={onVideoRef}
        src={resolvedUrl}
        className={className}
        playsInline
        controls={controls}
        autoPlay={autoPlay}
        muted={muted}
        loop={loop}
        onError={() => setMediaFailed(true)}
      />
    );
  }

  return (
    <img
      src={resolvedUrl}
      alt={post.title}
      referrerPolicy="no-referrer"
      onError={() => setMediaFailed(true)}
      className={className}
    />
  );
};

interface BlogOffersViewProps {
  entrySource: 'landing' | 'client_portal' | 'blog';
  onBack: () => void;
}

export const BlogOffersView: React.FC<BlogOffersViewProps> = ({ entrySource, onBack }) => {
  const [visitor, setVisitor] = useState<BlogVisitorSession | null>(loadVisitorSession);
  const [regName, setRegName] = useState('');
  const [regWhatsapp, setRegWhatsapp] = useState('');
  const [regError, setRegError] = useState<string | null>(null);
  const [regSubmitting, setRegSubmitting] = useState(false);

  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [settings, setSettings] = useState<WorkshopSettings | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<'all' | BlogPostCategory>('all');

  // Reels full-screen viewer state (synced with browser history for back navigation)
  const [activeReelIndex, setActiveReelIndex] = useState<number | null>(null);
  const [isMuted, setIsMuted] = useState(true);
  const [isPaused, setIsPaused] = useState(false);
  const videoRefs = useRef<Map<number, HTMLVideoElement | null>>(new Map());
  const reelContainerRef = useRef<HTMLDivElement | null>(null);

  const [interestSentForId, setInterestSentForId] = useState<string | null>(null);
  const [interestSending, setInterestSending] = useState(false);

  useEffect(() => {
    const unsubPosts = onSnapshot(
      query(collection(db, 'blogPosts'), where('active', '==', true), limit(100)),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as BlogPost)
          .sort((a, b) => (b.sortOrder || 0) - (a.sortOrder || 0));
        setPosts(list);
      },
      () => {},
    );

    const unsubSettings = onSnapshot(
      doc(db, 'workshopSettings', 'main'),
      (snap) => {
        if (snap.exists()) setSettings(snap.data() as WorkshopSettings);
      },
      () => {},
    );

    return () => {
      unsubPosts();
      unsubSettings();
    };
  }, []);

  // Close Reels viewer cleanly when user presses browser/device Back button
  useEffect(() => {
    const handlePopState = () => {
      if (activeReelIndex !== null) {
        setActiveReelIndex(null);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [activeReelIndex]);

  const displayedPosts = useMemo(() => {
    const source = posts.length > 0 ? posts : DEFAULT_SHOWCASE_POSTS;
    if (selectedCategory === 'all') return source;
    return source.filter((p) => p.category === selectedCategory);
  }, [posts, selectedCategory]);

  const openReel = (index: number) => {
    setActiveReelIndex(index);
    setIsPaused(false);
    if (typeof window !== 'undefined') {
      window.history.pushState({ ...(window.history.state || {}), cmReelOpen: true }, '', window.location.href);
    }
  };

  const closeReel = () => {
    setActiveReelIndex(null);
    if (typeof window !== 'undefined' && window.history.state?.cmReelOpen) {
      window.history.back();
    }
  };

  const navigateReel = (delta: number) => {
    if (activeReelIndex === null) return;
    const next = Math.max(0, Math.min(displayedPosts.length - 1, activeReelIndex + delta));
    setActiveReelIndex(next);
    setIsPaused(false);
  };

  useEffect(() => {
    if (activeReelIndex === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeReel();
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') navigateReel(1);
      if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') navigateReel(-1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeReelIndex, displayedPosts.length]);

  useEffect(() => {
    if (activeReelIndex === null) return;
    const el = videoRefs.current.get(activeReelIndex);
    if (el) {
      if (isPaused) el.pause();
      else void el.play().catch(() => {});
    }
  }, [activeReelIndex, isPaused]);

  const handleRegisterWhatsapp = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError(null);
    const digits = regWhatsapp.replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 15) {
      setRegError('Ingresa tu número de WhatsApp válido (mínimo 10 dígitos).');
      return;
    }

    setRegSubmitting(true);
    try {
      const cleanName = regName.trim();
      await registerBlogLead({
        whatsapp: regWhatsapp.trim(),
        name: cleanName || undefined,
        source: entrySource,
      });
      await tryNotifyAdminBlogLead({
        whatsapp: regWhatsapp.trim(),
        name: cleanName || undefined,
      });
      const session: BlogVisitorSession = {
        whatsapp: regWhatsapp.trim(),
        ...(cleanName ? { name: cleanName } : {}),
      };
      saveVisitorSession(session);
      setVisitor(session);
      setRegName('');
      setRegWhatsapp('');
    } catch (err) {
      setRegError(err instanceof Error ? err.message : 'No se pudo registrar tu acceso.');
    } finally {
      setRegSubmitting(false);
    }
  };

  const handleOfferInterest = async (post: BlogPost) => {
    if (!visitor) return;
    setInterestSending(true);
    try {
      await registerBlogLead({
        whatsapp: visitor.whatsapp,
        name: visitor.name,
        source: 'blog',
        interestedPostTitle: post.title,
      });
      await tryNotifyAdminBlogLead({
        whatsapp: visitor.whatsapp,
        name: visitor.name,
        interestedPostTitle: post.title,
      });
      setInterestSentForId(post.id);
    } finally {
      setInterestSending(false);
    }
  };

  const activeReelPost = activeReelIndex !== null ? displayedPosts[activeReelIndex] : null;

  return (
    <div className="min-h-screen bg-[#060608] text-[#F5EFE0]">
      {/* Compact Sticky Header */}
      <header className="sticky top-0 z-30 border-b border-[#D4AF37]/20 bg-[#08080C]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-3.5">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-[40px] items-center gap-2 text-xs font-semibold text-[#E5D9BC] hover:text-[#F3D878] transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-4 w-4" />
            Regresar
          </button>

          <p className="font-display text-sm sm:text-base font-bold text-[#F3D878] truncate">
            Blog y Ofertas · Talleres Medina
          </p>

          <span className="hidden sm:inline-block text-xs text-[#C9C1AD] whitespace-nowrap shrink-0">
            {BLOG_FIXED_AUTHOR}
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-5 py-8 sm:py-10">
        {/* =============================================================== */}
        {/* GATE: Must register WhatsApp before seeing Blog or admin phone  */}
        {/* =============================================================== */}
        {!visitor ? (
          <section className="mx-auto max-w-5xl overflow-hidden rounded-2xl border border-[#D4AF37]/40 bg-[#0C0C12] grid grid-cols-1 lg:grid-cols-12">
            {/* Left Visual Preview (No admin number exposed) */}
            <div className="relative lg:col-span-6 min-h-[280px] lg:min-h-[520px] overflow-hidden">
              <img
                src={offerReelIndustrial}
                alt="Vista previa de equipos y servicios en oferta"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#060608]/95 via-[#060608]/55 to-[#060608]/25" />
              <div className="absolute inset-x-0 bottom-0 p-6 sm:p-8 space-y-2">
                <p className="text-xs font-semibold tracking-wide text-[#F3D878]">
                  {BLOG_FIXED_AUTHOR}
                </p>
                <h1
                  className="font-display text-2xl sm:text-3xl font-bold text-[#F8E7AE] leading-tight"
                  style={{ textWrap: 'balance' }}
                >
                  Ofertas exclusivas, equipos en venta y reels del taller
                </h1>
                <p className="text-sm text-[#D8D0BE] leading-relaxed">
                  Accede a videos tipo reels, fotografías reales y promociones vigentes publicadas directamente por el taller.
                </p>
              </div>
            </div>

            {/* Right Private WhatsApp Registration Gate */}
            <div className="lg:col-span-6 flex flex-col justify-center p-6 sm:p-10 space-y-6">
              <div className="space-y-2">
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#D4AF37]">
                  <Lock className="h-4 w-4" />
                  Acceso privado por WhatsApp
                </div>
                <h2 className="font-display text-2xl font-bold text-[#F6E3A1]">
                  Registra tu WhatsApp para entrar
                </h2>
                <p className="text-xs sm:text-sm text-[#B8AF9B] leading-relaxed">
                  Tu número se envía de forma privada únicamente al administrador de Talleres Medina. Ningún dato de contacto del taller se muestra antes de registrarte.
                </p>
              </div>

              {regError && (
                <div className="rounded-lg border border-red-500/40 bg-red-950/50 p-3 text-xs text-red-200">
                  {regError}
                </div>
              )}

              <form onSubmit={(e) => void handleRegisterWhatsapp(e)} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-[#D8D0BE] mb-1">
                    Nombre (opcional)
                  </label>
                  <input
                    type="text"
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="Ej. Carlos Mendoza"
                    className="w-full min-h-[44px] rounded-lg border border-[#D4AF37]/30 bg-[#07070A] px-3.5 py-2.5 text-sm text-[#F5EFE0] focus-visible:outline-2 focus-visible:outline-[#F3D878]"
                  />
                </div>

                <div>
                  <p className="text-xs font-semibold text-[#F3D878] mb-1">
                    Registrarse con número de WhatsApp
                  </p>
                  <input
                    type="tel"
                    required
                    minLength={10}
                    value={regWhatsapp}
                    onChange={(e) => setRegWhatsapp(e.target.value)}
                    placeholder="Ej. 5512345678"
                    className="w-full min-h-[44px] rounded-lg border border-[#D4AF37]/40 bg-[#07070A] px-3.5 py-2.5 text-sm font-mono text-[#F5EFE0] tabular-nums focus-visible:outline-2 focus-visible:outline-[#F3D878]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={regSubmitting}
                  className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#F3D878] via-[#D4AF37] to-[#B88D1E] py-3 text-sm font-bold text-[#060608] hover:brightness-105 transition-all disabled:opacity-50"
                >
                  <MessageCircle className="h-4 w-4" />
                  {regSubmitting ? 'Registrando acceso...' : 'Registrar WhatsApp y ver ofertas'}
                </button>
              </form>
            </div>
          </section>
        ) : (
          /* =============================================================== */
          /* UNLOCKED BLOG & REELS GALLERY (NO DATES, FIXED AUTHOR ONLY)     */
          /* =============================================================== */
          <div className="space-y-8">
            <div className="flex flex-col gap-5 border-b border-[#D4AF37]/20 pb-6 lg:flex-row lg:items-end lg:justify-between">
              <div className="space-y-2 max-w-2xl">
                <p className="text-xs font-semibold text-[#D4AF37]">
                  {BLOG_FIXED_AUTHOR}
                </p>
                <h1
                  className="font-display text-3xl sm:text-4xl font-bold text-[#F6E3A1] leading-tight"
                  style={{ textWrap: 'balance' }}
                >
                  Ofertas, videos y equipos disponibles
                </h1>
                <p className="text-sm text-[#C9C1AD]">
                  Toca cualquier publicación para abrir la vista tipo Reels y solicitar información directa.
                </p>
              </div>

              {/* Interactive Filter Controls */}
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-[#101016] p-1.5">
                {(
                  [
                    ['all', 'Todo'],
                    ['equipo_venta', 'Equipos en venta'],
                    ['servicio_oferta', 'Servicios en oferta'],
                    ['refaccion_oferta', 'Refacciones'],
                    ['tip_taller', 'Tips'],
                  ] as Array<['all' | BlogPostCategory, string]>
                ).map(([cat, label]) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`min-h-[36px] rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      selectedCategory === cat
                        ? 'bg-[#D4AF37] text-[#060608]'
                        : 'text-[#C9C1AD] hover:text-[#F5EFE0] hover:bg-[#191922]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {posts.length === 0 && (
              <p className="text-xs text-[#C9C1AD]">
                Muestra editorial de Talleres Medina · El administrador publicará nuevas ofertas, fotos y videos desde su panel técnico.
              </p>
            )}

            {displayedPosts.length === 0 ? (
              <div className="rounded-2xl border border-[#D4AF37]/20 bg-[#0D0D13] p-12 text-center space-y-2">
                <Clapperboard className="h-8 w-8 text-[#D4AF37] mx-auto" />
                <p className="text-sm font-semibold text-[#F3D878]">No hay publicaciones en esta categoría por ahora.</p>
                <p className="text-xs text-[#B3AA95]">{BLOG_FIXED_AUTHOR}</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                {displayedPosts.map((post, idx) => (
                  <article
                    key={post.id}
                    className="group flex flex-col overflow-hidden rounded-2xl border border-[#D4AF37]/25 bg-[#0C0C12] transition-transform duration-200 hover:-translate-y-0.5 hover:border-[#D4AF37]/60"
                  >
                    <button
                      type="button"
                      onClick={() => openReel(idx)}
                      className="relative aspect-[9/16] w-full overflow-hidden bg-[#07070A] text-left focus-visible:outline-2 focus-visible:outline-[#F3D878]"
                    >
                      <BlogMediaDisplay
                        post={post}
                        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                        muted
                        loop
                      />
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#060608]/95 via-[#060608]/35 to-transparent" />

                      {post.mediaType === 'video' && (
                        <div className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-[#060608]/75 text-[#F3D878] backdrop-blur-sm">
                          <Play className="h-4 w-4 fill-current ml-0.5" />
                        </div>
                      )}

                      <div className="absolute inset-x-0 bottom-0 p-4 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-[#E5C158]">
                          <span>{BLOG_CATEGORY_LABELS[post.category]}</span>
                          {post.offerPrice && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-bold text-[#F8E7AE] tabular-nums">{post.offerPrice}</span>
                            </>
                          )}
                        </div>
                        <h2 className="font-display text-lg font-bold text-[#F6E3A1] leading-snug">
                          {post.title}
                        </h2>
                        <p className="text-xs text-[#D8D0BE] line-clamp-2 leading-relaxed">
                          {post.description}
                        </p>
                        <p className="pt-1 text-[11px] text-[#B3AA95]">
                          {BLOG_FIXED_AUTHOR}
                        </p>
                      </div>
                    </button>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {/* =============================================================== */}
      {/* FULL-SCREEN REELS VIEWER (NO DATES, FIXED AUTHOR ONLY)          */}
      {/* =============================================================== */}
      {activeReelPost && activeReelIndex !== null && (
        <div
          ref={reelContainerRef}
          role="dialog"
          aria-modal="true"
          aria-label={activeReelPost.title}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 backdrop-blur-md p-0 sm:p-6"
        >
          <div className="relative flex h-full w-full max-w-[440px] flex-col overflow-hidden bg-[#060608] sm:h-[92vh] sm:rounded-3xl sm:border sm:border-[#D4AF37]/40">
            {/* Top Controls */}
            <div className="absolute inset-x-0 top-0 z-20 flex items-center justify-between p-4 bg-gradient-to-b from-black/80 to-transparent">
              <span className="text-xs font-semibold text-[#F3D878]">
                {BLOG_FIXED_AUTHOR}
              </span>
              <div className="flex items-center gap-2">
                {activeReelPost.mediaType === 'video' && (
                  <>
                    <button
                      type="button"
                      onClick={() => setIsPaused((p) => !p)}
                      aria-label={isPaused ? 'Reproducir' : 'Pausar'}
                      className="flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
                    >
                      {isPaused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsMuted((m) => !m)}
                      aria-label={isMuted ? 'Activar sonido' : 'Silenciar'}
                      className="flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
                    >
                      {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={closeReel}
                  aria-label="Cerrar reel"
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Media Surface */}
            <div className="relative flex-1 bg-black">
              <BlogMediaDisplay
                post={activeReelPost}
                className="h-full w-full object-cover"
                autoPlay
                muted={isMuted}
                loop
                onVideoRef={(el) => videoRefs.current.set(activeReelIndex, el)}
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/95 via-black/30 to-transparent" />

              {/* Reel Up/Down Navigation */}
              {displayedPosts.length > 1 && (
                <div className="absolute right-3 top-1/2 z-20 flex -translate-y-1/2 flex-col gap-2">
                  <button
                    type="button"
                    disabled={activeReelIndex === 0}
                    onClick={() => navigateReel(-1)}
                    aria-label="Publicación anterior"
                    className="flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80 disabled:opacity-30"
                  >
                    <ChevronUp className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    disabled={activeReelIndex === displayedPosts.length - 1}
                    onClick={() => navigateReel(1)}
                    aria-label="Siguiente publicación"
                    className="flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80 disabled:opacity-30"
                  >
                    <ChevronDown className="h-5 w-5" />
                  </button>
                </div>
              )}
            </div>

            {/* Bottom Details & Interest Action (NO DATES) */}
            <div className="absolute inset-x-0 bottom-0 z-20 p-5 space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#E5C158]">
                <span>{BLOG_CATEGORY_LABELS[activeReelPost.category]}</span>
                {activeReelPost.offerPrice && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-bold text-[#F8E7AE] tabular-nums">{activeReelPost.offerPrice}</span>
                  </>
                )}
              </div>

              <h3 className="font-display text-xl font-bold text-white leading-snug">
                {activeReelPost.title}
              </h3>

              <p className="text-sm text-[#E5DEC9] leading-relaxed max-h-28 overflow-y-auto">
                {activeReelPost.description}
              </p>

              <p className="text-xs text-[#C9C1AD]">
                {BLOG_FIXED_AUTHOR}
              </p>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {interestSentForId === activeReelPost.id ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" />
                    Interés enviado de forma privada a Talleres Medina
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={interestSending}
                    onClick={() => void handleOfferInterest(activeReelPost)}
                    className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#F3D878] to-[#D4AF37] px-4 py-2.5 text-xs font-bold text-[#060608] hover:brightness-105 disabled:opacity-50"
                  >
                    <MessageCircle className="h-4 w-4" />
                    {interestSending ? 'Enviando...' : 'Me interesa esta oferta'}
                  </button>
                )}

                {/* Only reveal direct workshop WhatsApp button AFTER visitor has registered their own WhatsApp */}
                {visitor && settings?.adminWhatsapp && (
                  <a
                    href={buildWaMeLink(
                      settings.adminWhatsapp,
                      `Hola Talleres Medina, me interesa la oferta: "${activeReelPost.title}". Mi WhatsApp registrado es ${visitor.whatsapp}.`,
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#D4AF37]/50 bg-[#0C0C12]/90 px-4 py-2.5 text-xs font-semibold text-[#F3D878] hover:bg-[#1A1A24]"
                  >
                    Abrir WhatsApp
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
