const YOUTUBE_ID = /^[A-Za-z0-9_-]{6,}$/;

/** Public preview image for a YouTube link; null for any other kind of video. */
export function youtubeThumbnailUrl(raw: string | null | undefined): string | null {
  const input = raw?.trim();
  if (!input) return null;

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  const path = url.pathname.split('/').filter(Boolean);

  let id: string | null | undefined;
  if (host === 'youtu.be') {
    id = path[0];
  } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    id = ['embed', 'shorts', 'live', 'v'].includes(path[0])
      ? path[1]
      : url.searchParams.get('v');
  }
  return id && YOUTUBE_ID.test(id) ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null;
}
