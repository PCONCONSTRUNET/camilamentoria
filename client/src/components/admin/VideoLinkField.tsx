import React from 'react';
import { Input } from '../ui/Input';
import { parseVideoLink } from '../../lib/videoLink';

interface VideoLinkFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
}

/** Link input that shows the pasted video right away, so a wrong link is noticed before saving. */
export function VideoLinkField({ label, value, onChange }: VideoLinkFieldProps) {
  const video = parseVideoLink(value);
  return (
    <div className="space-y-2">
      <Input
        label={label}
        inputMode="url"
        placeholder="https://www.youtube.com/watch?v=..."
        value={value}
        onChange={(e) => onChange(e.target.value)}
        hint="Aceita YouTube (inclusive não listado e Shorts), Vimeo, Google Drive ou arquivo .mp4."
      />
      {video && !video.recognized && (
        <p className="rounded-lg border border-[#F0DCAD] bg-[#FFFDF7] px-2.5 py-1.5 text-xs text-[#6B4B06]">
          Não reconheci este link como vídeo. Confira se copiou o endereço completo.
        </p>
      )}
      {video?.recognized && (
        <div className="aspect-video w-full overflow-hidden rounded-xl border border-[#DFD2E3] bg-black">
          {video.kind === 'iframe' ? (
            <iframe src={video.src} title="Prévia do vídeo" className="h-full w-full" allowFullScreen />
          ) : (
            <video src={video.src} controls playsInline preload="metadata" className="h-full w-full" />
          )}
        </div>
      )}
    </div>
  );
}
