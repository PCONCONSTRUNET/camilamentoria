export interface VideoSource {
  kind: 'iframe' | 'video';
  src: string;
  /** False when the link is neither a known platform nor a direct video file. */
  recognized: boolean;
}

const YOUTUBE_ID = /^[A-Za-z0-9_-]{6,}$/;

/** Turns a pasted link (YouTube, Vimeo, Google Drive or a video file) into something playable. */
export function parseVideoLink(raw: string): VideoSource | null {
  const input = raw.trim();
  if (!input) return null;
  if (input.startsWith('/')) return { kind: 'video', src: input, recognized: true };

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
  } catch {
    return { kind: 'video', src: input, recognized: false };
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  const path = url.pathname.split('/').filter(Boolean);
  const iframe = (src: string): VideoSource => ({ kind: 'iframe', src, recognized: true });

  if (host === 'youtu.be' || host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const id =
      host === 'youtu.be'
        ? path[0]
        : ['embed', 'shorts', 'live', 'v'].includes(path[0])
          ? path[1]
          : url.searchParams.get('v');
    if (id && YOUTUBE_ID.test(id)) return iframe(`https://www.youtube.com/embed/${id}?rel=0`);
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const at = path.findIndex((part) => /^\d+$/.test(part));
    if (at >= 0) {
      // Unlisted videos carry a hash, either as the next path segment or as ?h=
      const hash = url.searchParams.get('h') ?? path[at + 1];
      return iframe(
        `https://player.vimeo.com/video/${path[at]}${hash ? `?h=${encodeURIComponent(hash)}` : ''}`,
      );
    }
  }
  if (host === 'drive.google.com') {
    const id = path[0] === 'file' && path[1] === 'd' ? path[2] : url.searchParams.get('id');
    if (id) return iframe(`https://drive.google.com/file/d/${encodeURIComponent(id)}/preview`);
  }
  return {
    kind: 'video',
    src: url.href,
    recognized: /\.(mp4|webm|mov|m4v)$/i.test(url.pathname),
  };
}
