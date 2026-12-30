import React from 'react';
import { ArrowRight, Clapperboard, Tag } from 'lucide-react';
import offersBannerBg from '../assets/images/offers_banner_bg_1798673713340.jpg';

interface BlogOffersBannerProps {
  onOpenBlog: () => void;
  variant?: 'landing' | 'client';
}

export const BlogOffersBanner: React.FC<BlogOffersBannerProps> = ({
  onOpenBlog,
  variant = 'landing',
}) => {
  const isClient = variant === 'client';

  return (
    <section
      aria-label="Blog de ofertas y reels exclusivos de Talleres Medina"
      className={isClient ? 'w-full' : 'mx-auto max-w-7xl px-6 py-10'}
    >
      <button
        type="button"
        onClick={onOpenBlog}
        className={`group relative w-full overflow-hidden rounded-2xl border text-left transition-transform duration-200 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-[#F3D878] ${
          isClient
            ? 'border-[#E5C158]/70 shadow-[0_18px_50px_rgba(212,175,55,0.20)]'
            : 'border-[#D4AF37]/50 shadow-[0_14px_40px_rgba(212,175,55,0.12)]'
        }`}
      >
        {/* Background Editorial Photo */}
        <img
          src={offersBannerBg}
          alt="Máquinas de coser y ofertas exclusivas de Talleres Medina"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover object-center transition-transform duration-500 group-hover:scale-[1.03]"
        />

        {/* Measured Contrast Scrim for Crisp WCAG Legibility */}
        <div
          className={`absolute inset-0 ${
            isClient
              ? 'bg-gradient-to-r from-[#060608]/95 via-[#060608]/82 to-[#060608]/40'
              : 'bg-gradient-to-r from-[#060608]/95 via-[#060608]/80 to-[#060608]/35'
          }`}
        />

        {/* Subtle Gold Specular Top Line */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#F3D878] to-transparent opacity-80" />

        <div
          className={`relative z-10 flex flex-col justify-between gap-6 md:flex-row md:items-center ${
            isClient ? 'p-7 sm:p-10' : 'p-6 sm:p-9'
          }`}
        >
          <div className="max-w-2xl space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold tracking-wide text-[#F3D878]">
              <Clapperboard className="h-4 w-4 text-[#D4AF37] shrink-0" />
              <span>Reels, fotos y promociones exclusivas</span>
              <span aria-hidden="true">·</span>
              <span className="text-[#E5C158]">Hecho por talleres Medina</span>
            </div>

            <h2
              className={`font-display font-bold tracking-tight text-[#F8E7AE] leading-[1.1] ${
                isClient ? 'text-2xl sm:text-4xl' : 'text-2xl sm:text-3xl'
              }`}
              style={{ textWrap: 'balance' }}
            >
              {isClient
                ? 'Explora nuestras ofertas en video y máquinas en venta'
                : 'Blog de Ofertas, Equipos y Servicios en Video'}
            </h2>

            <p className="text-sm sm:text-[15px] leading-relaxed text-[#E3DCCB] max-w-xl">
              Mira videos tipo reels y fotografías reales de máquinas en venta, mantenimiento y servicios en promoción. Registra tu número de WhatsApp para acceder al catálogo privado.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row md:flex-col items-start sm:items-center md:items-end gap-3 shrink-0">
            <span
              className={`inline-flex items-center gap-2.5 rounded-xl bg-gradient-to-r from-[#F3D878] via-[#D4AF37] to-[#B88D1E] font-bold text-[#060608] transition-all duration-150 group-hover:brightness-105 whitespace-nowrap ${
                isClient ? 'px-7 py-4 text-sm sm:text-base' : 'px-6 py-3.5 text-sm'
              }`}
            >
              <Tag className="h-4 w-4 shrink-0" />
              Entrar a Ofertas y Reels
              <ArrowRight className="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-1" />
            </span>
            <span className="text-xs text-[#D8C89E]">
              Acceso exclusivo registrando tu WhatsApp
            </span>
          </div>
        </div>
      </button>
    </section>
  );
};
