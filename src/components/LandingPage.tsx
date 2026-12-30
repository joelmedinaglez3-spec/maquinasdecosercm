import React, { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Check, Copy, Lock, Share2, ShieldCheck, Wrench } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import { BlogOffersBanner } from './BlogOffersBanner';

interface LandingPageProps {
  onOpenAdmin: () => void;
  onOpenClient: () => void;
  onOpenBlog: () => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({ onOpenAdmin, onOpenClient, onOpenBlog }) => {
  const [copiedLink, setCopiedLink] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);

  const clientPortalUrl = `${typeof window !== 'undefined' ? window.location.origin : ''}/?portal=clientes`;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(clientPortalUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2400);
    } catch {
      // Clipboard blocked
    }
  };

  const handleShareWhatsapp = () => {
    const msg = `Bienvenido a Máquinas de Coser CM – Talleres Medina. Solicita tu reparación, cotización o consulta el avance de tu máquina en tiempo real aquí: ${clientPortalUrl}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="min-h-screen bg-[#060608] text-[#F5EFE0] selection:bg-[#D4AF37]/30 selection:text-[#F8E49C]">
      {/* Subtle Radial Gold Atmosphere */}
      <div
        className="pointer-events-none fixed inset-0 opacity-40"
        style={{
          background:
            'radial-gradient(ellipse 75% 45% at 50% 0%, rgba(212, 175, 55, 0.14), transparent 70%)',
        }}
      />

      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="relative z-20 border-b border-[#D4AF37]/15 bg-[#060608]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-6 py-4">
          <a
            href="#inicio"
            className="font-display text-lg font-bold tracking-tight text-[#E5C158] whitespace-nowrap shrink-0"
          >
            Máquinas de Coser CM
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#C9C1AD]">
            <a href="#presentacion" className="hover:text-[#F3D878] transition-colors whitespace-nowrap shrink-0">
              Nosotros
            </a>
            <a href="#especialidades" className="hover:text-[#F3D878] transition-colors whitespace-nowrap shrink-0">
              Servicios
            </a>
            <a href="#accesos" className="hover:text-[#F3D878] transition-colors whitespace-nowrap shrink-0">
              Portales
            </a>
            <button
              type="button"
              onClick={onOpenBlog}
              className="hover:text-[#F3D878] transition-colors whitespace-nowrap shrink-0"
            >
              Ofertas y Reels
            </button>
            <a href="#compartir" className="hover:text-[#F3D878] transition-colors whitespace-nowrap shrink-0">
              Compartir
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenClient}
              className="rounded-lg bg-[#D4AF37] px-4 py-2 text-xs font-semibold text-[#060608] hover:bg-[#E5C158] transition-colors whitespace-nowrap shrink-0"
            >
              Portal de Clientes
            </button>
          </div>
        </div>
      </header>

      <main className="relative z-10">
        {/* Hero Section */}
        <section id="inicio" className="mx-auto max-w-7xl px-6 pt-12 pb-16 lg:pt-16 lg:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            {/* Left Content */}
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-7 flex flex-col justify-between space-y-8"
            >
              <div className="space-y-5">
                <p className="text-xs font-medium tracking-[0.2em] text-[#D4AF37] uppercase">
                  Talleres Medina · Especialistas desde 1999
                </p>

                <h1
                  className="font-display font-bold tracking-tight text-[#F6E3A1] leading-[1.08]"
                  style={{ fontSize: 'clamp(2.25rem, 4.2vw, 3.65rem)', textWrap: 'balance' }}
                >
                  Precisión técnica para máquinas de coser industriales y domésticas
                </h1>

                <div id="presentacion" className="space-y-3 text-[15px] leading-relaxed text-[#D8D0BE] max-w-2xl">
                  <p className="font-medium text-[#F5EFE0]">
                    Bienvenido a Máquinas de Coser CM – Talleres Medina.
                  </p>
                  <p>
                    Somos un taller especializado en reparación, mantenimiento y diagnóstico de máquinas de coser
                    industriales y domésticas. Desde 1999 hemos desarrollado experiencia en el ramo, trabajando con
                    compromiso, dedicación y pasión por nuestro oficio.
                  </p>
                  <p>
                    Nuestro objetivo es ofrecerte soluciones confiables, atención personalizada y un servicio
                    profesional, cuidando cada detalle para que tu máquina vuelva a funcionar en las mejores
                    condiciones posibles. Aquí podrás solicitar servicios, recibir cotizaciones, consultar el avance de
                    tus reparaciones y mantenerte informado en todo momento.
                  </p>
                  <p className="text-[#E5C158] font-medium">
                    Tu confianza es nuestra prioridad. Tu máquina está en manos de especialistas.
                  </p>
                </div>
              </div>

              {/* Dual Primary Portal Accesses */}
              <div id="accesos" className="pt-2 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <button
                    type="button"
                    onClick={onOpenClient}
                    className="group flex items-center justify-between gap-4 rounded-xl bg-gradient-to-r from-[#D4AF37] to-[#B88D1E] px-6 py-4 text-left text-[#060608] transition-transform duration-150 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-[#F3D878]"
                  >
                    <div>
                      <span className="block font-display text-base font-bold tracking-wide">
                        PORTAL DE CLIENTES
                      </span>
                      <span className="block text-xs font-medium text-[#060608]/80 mt-0.5">
                        Solicitar servicio, cotizaciones y seguimiento
                      </span>
                    </div>
                    <ArrowRight className="w-5 h-5 shrink-0 transition-transform group-hover:translate-x-1" />
                  </button>

                  <button
                    type="button"
                    onClick={onOpenAdmin}
                    className="group flex items-center justify-between gap-4 rounded-xl border border-[#D4AF37]/45 bg-[#101015] px-6 py-4 text-left text-[#F3D878] transition-colors duration-150 hover:border-[#D4AF37] hover:bg-[#16161D] focus-visible:outline-2 focus-visible:outline-[#F3D878]"
                  >
                    <div>
                      <span className="block font-display text-base font-bold tracking-wide">
                        MI PORTAL TÉCNICO
                      </span>
                      <span className="block text-xs text-[#C9C1AD] mt-0.5">
                        Acceso privado del administrador
                      </span>
                    </div>
                    <Lock className="w-5 h-5 shrink-0 text-[#D4AF37]" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-4 pt-1">
                  <PWAInstallButton variant="dark" />
                  <span className="text-xs text-[#9D9583]">
                    Disponible para instalación en Android, iOS y escritorio
                  </span>
                </div>
              </div>
            </motion.div>

            {/* Right Visual Showcase with Custom Logo */}
            <motion.div
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.5, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-5 flex flex-col"
            >
              <div className="relative flex-1 overflow-hidden rounded-2xl border border-[#D4AF37]/30 bg-[#0B0B10] flex flex-col justify-between p-6">
                <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-[#07070A] border border-[#D4AF37]/20">
                  {!logoFailed ? (
                    <img
                      src="/assets/aistudio/IMG-20261212-WA9844_2d33eeac.jpg"
                      alt="Logotipo oficial Casa Medina – Máquinas de Coser CM"
                      referrerPolicy="no-referrer"
                      onError={() => setLogoFailed(true)}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#121218] to-[#060608] p-6 text-center">
                      <span className="font-display text-4xl font-extrabold tracking-widest text-[#D4AF37]">CM</span>
                      <span className="mt-2 text-xs tracking-[0.25em] text-[#E5C158]">CASA MEDINA · MÁQUINAS DE COSER</span>
                    </div>
                  )}
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#060608]/75 via-transparent to-transparent" />
                </div>

                <div className="mt-6 grid grid-cols-3 gap-4 border-t border-[#D4AF37]/20 pt-5">
                  <div>
                    <p className="font-mono text-xl font-bold text-[#F3D878] tabular-nums">25+</p>
                    <p className="text-xs text-[#B3AA95] mt-1">Años de trayectoria</p>
                  </div>
                  <div>
                    <p className="font-mono text-xl font-bold text-[#F3D878] tabular-nums">18</p>
                    <p className="text-xs text-[#B3AA95] mt-1">Etapas trazables</p>
                  </div>
                  <div>
                    <p className="font-mono text-xl font-bold text-[#F3D878] tabular-nums">100%</p>
                    <p className="text-xs text-[#B3AA95] mt-1">Seguimiento real</p>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        </section>

        {/* Prominent Blog & Offers Reels Banner */}
        <BlogOffersBanner variant="landing" onOpenBlog={onOpenBlog} />

        {/* Capabilities Strip */}
        <section id="especialidades" className="border-t border-[#D4AF37]/15 bg-[#0A0A0E] py-16">
          <div className="mx-auto max-w-7xl px-6 space-y-10">
            <div className="max-w-2xl">
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#F3D878]">
                Atención integral para cada máquina
              </h2>
              <p className="mt-2 text-sm text-[#C9C1AD]">
                Control real conectado entre el taller técnico y el portal exclusivo de cada cliente.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="rounded-xl border border-[#D4AF37]/20 bg-[#0F0F14] p-6 space-y-3">
                <Wrench className="w-5 h-5 text-[#D4AF37]" />
                <h3 className="font-display text-lg font-semibold text-[#F6E3A1]">
                  01. Diagnóstico y Reparación
                </h3>
                <p className="text-sm text-[#C9C1AD] leading-relaxed">
                  Rectas industriales, overlock, collarete, bordadoras y máquinas domésticas con evidencia fotográfica autorizada y póliza de garantía.
                </p>
              </div>

              <div className="rounded-xl border border-[#D4AF37]/20 bg-[#0F0F14] p-6 space-y-3">
                <ShieldCheck className="w-5 h-5 text-[#D4AF37]" />
                <h3 className="font-display text-lg font-semibold text-[#F6E3A1]">
                  02. Cotizaciones y Documentos PDF
                </h3>
                <p className="text-sm text-[#C9C1AD] leading-relaxed">
                  Recibe tu cotización desglosada, autoriza desde tu teléfono y descarga comprobantes con código QR y membrete oficial.
                </p>
              </div>

              <div className="rounded-xl border border-[#D4AF37]/20 bg-[#0F0F14] p-6 space-y-3">
                <Share2 className="w-5 h-5 text-[#D4AF37]" />
                <h3 className="font-display text-lg font-semibold text-[#F6E3A1]">
                  03. Citas a Domicilio y Urgencias
                </h3>
                <p className="text-sm text-[#C9C1AD] leading-relaxed">
                  Agenda en horarios disponibles reales del técnico con 24 horas de anticipación o solicita atención urgente el mismo día (10:00 a 17:00 hrs).
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Shareable Client Portal Link Section */}
        <section id="compartir" className="border-t border-[#D4AF37]/15 py-14">
          <div className="mx-auto max-w-7xl px-6">
            <div className="rounded-2xl border border-[#D4AF37]/25 bg-[#0E0E13] p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
              <div className="space-y-2 max-w-2xl">
                <h2 className="font-display text-xl font-bold text-[#F3D878]">
                  Dirección independiente del Portal de Clientes
                </h2>
                <p className="text-sm text-[#C9C1AD]">
                  Comparte este enlace directo por WhatsApp para que tus clientes registren sus máquinas, soliciten citas y den seguimiento en tiempo real.
                </p>
                <p className="font-mono text-xs text-[#E5C158] break-all pt-1">{clientPortalUrl}</p>
              </div>

              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleCopyLink()}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#D4AF37]/40 bg-[#17171F] px-4 py-2.5 text-sm font-medium text-[#F5EFE0] hover:bg-[#1F1F2A] transition-colors whitespace-nowrap"
                >
                  {copiedLink ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4 text-[#D4AF37]" />}
                  {copiedLink ? 'Enlace copiado' : 'Copiar enlace'}
                </button>
                <button
                  type="button"
                  onClick={handleShareWhatsapp}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#D4AF37] px-4 py-2.5 text-sm font-semibold text-[#060608] hover:bg-[#E5C158] transition-colors whitespace-nowrap"
                >
                  <Share2 className="w-4 h-4" />
                  Compartir por WhatsApp
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#D4AF37]/15 py-8 text-center text-xs text-[#8E8675]">
        <div className="mx-auto max-w-7xl px-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <span>© {new Date().getFullYear()} Máquinas de Coser CM – Talleres Medina. Experiencia desde 1999.</span>
          <div className="flex items-center gap-6">
            <button type="button" onClick={onOpenBlog} className="hover:text-[#E5C158] transition-colors">
              Ofertas y Reels
            </button>
            <button type="button" onClick={onOpenClient} className="hover:text-[#E5C158] transition-colors">
              Portal de Clientes
            </button>
            <button type="button" onClick={onOpenAdmin} className="hover:text-[#E5C158] transition-colors">
              Portal Técnico
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
