import React from 'react';
import { Play } from 'lucide-react';
import { parseVideoLink } from '../../lib/videoLink';

interface IntroVideoPlayerProps {
  url: string;
  title?: string;
  /** The video address is still being fetched: do not announce it as "coming soon". */
  loading?: boolean;
}

/**
 * Shared responsive 16:9 presentation video player for the Landing Page
 * and Admin Settings preview (supports YouTube, Vimeo, and uploaded MP4/WebM).
 */
export function IntroVideoPlayer({ url, title, loading = false }: IntroVideoPlayerProps) {
  const parsed = parseVideoLink(url);

  if (!parsed) {
    return (
      <div className="relative flex aspect-video w-full flex-col items-center justify-center overflow-hidden rounded-2xl border-[1.5px] border-[#C98C0E]/45 bg-gradient-to-br from-[#26002E] via-[#3E0049] to-[#561164] p-5 text-center shadow-[0_14px_34px_rgba(41,0,49,0.22)]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-12 -top-12 h-36 w-36 rounded-full bg-[#C98C0E]/15 blur-2xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-12 -left-12 h-36 w-36 rounded-full bg-[#DDA222]/15 blur-2xl"
        />

        <span className="relative flex h-14 w-14 items-center justify-center rounded-full border border-[#F0DCAD]/60 bg-white/15 text-[#FBE9C2] shadow-[0_0_24px_rgba(201,140,14,0.35)] backdrop-blur-xs">
          <Play className="ml-0.5 h-6 w-6 fill-current" />
        </span>

        <div className={`relative mt-3 space-y-1 ${loading ? 'invisible' : ''}`} aria-busy={loading}>
          <span className="inline-block rounded-full border border-[#C98C0E]/50 bg-[#290031]/60 px-3 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#F5D68B]">
            Em breve disponível
          </span>
          <p className="text-xs font-medium text-white/85 sm:text-sm">
            Apresentação oficial • Camila Machado
          </p>
        </div>
      </div>
    );
  }

  if (parsed.kind === 'iframe') {
    return (
      <div className="aspect-video w-full overflow-hidden rounded-2xl border-[1.5px] border-[#B69BC0] bg-black shadow-md">
        <iframe
          src={parsed.src}
          title={title || 'Apresentação Camila Machado Mentoria'}
          className="h-full w-full"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        />
      </div>
    );
  }

  return (
    <div className="aspect-video w-full overflow-hidden rounded-2xl border-[1.5px] border-[#B69BC0] bg-black shadow-md">
      <video src={parsed.src} controls playsInline preload="metadata" className="h-full w-full object-contain" />
    </div>
  );
}
