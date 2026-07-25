/** Only ordinary web links may leave Shiso for the user's default browser. */
export function isAllowedExternalUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.hostname.length > 0;
  } catch {
    return false;
  }
}

/**
 * The top-level renderer may reload its trusted document or change its hash, but
 * it may not navigate to another file, origin, path, or query. This works for the
 * packaged file URL and electron-vite's development server URL.
 */
export function isAllowedRendererNavigation(rawUrl: string, trustedRendererUrl: string): boolean {
  try {
    const candidate = new URL(rawUrl);
    const trusted = new URL(trustedRendererUrl);
    return (
      candidate.protocol === trusted.protocol &&
      candidate.origin === trusted.origin &&
      candidate.pathname === trusted.pathname &&
      candidate.search === trusted.search
    );
  } catch {
    return false;
  }
}
