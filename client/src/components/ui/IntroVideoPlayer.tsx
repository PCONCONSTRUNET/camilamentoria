import React from 'react';
import { Play } from 'lucide-react';

interface IntroVideoPlayerProps {
  url: string;
  title?: string;
}

function getEmbedUrl(raw: string): { kind: 'iframe' | 'video'; src: string } | null {
  const url = raw.trim();
  if (!url) return null;

  // YouTube (watch, youtu.be, shorts, embed)
  const ytMatch = url.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/,
  );
  if (ytMatch?.[1]) {
    return {
      kind: 'iframe',
      src: `https://www.youtube.com/embed/${ytMatch[1]}?rel=0`,
    };
  }

  // Vimeo
  const vimeoMatch = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
  if (vimeoMatch?.[1]) {
    return {
      kind: 'iframe',
      src: `https://player.vimeo.com/video/${vimeoMatch[1]}`,
    };
  }

  // Uploaded (/uploads/public/...) or direct video URL
  return { kind: 'video', src: url };
}

/**
 * Shared responsive 16:9 presentation video player for the Landing Page
 * and Admin Settings preview (supports YouTube, Vimeo, and uploaded MP4/WebM).
 */
export function IntroVideoPlayer({ url, title }: IntroVideoPlayerProps) {
  const parsed = getEmbedUrl(url);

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

        <div className="relative mt-3 space-y-1">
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
