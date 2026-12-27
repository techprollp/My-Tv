export const CINEMA_ASSETS = {
  appIcon: '/src/assets/images/my_tv_drive_icon_1798341411395.jpg',
  homeAmbientBg: '/src/assets/images/my_tv_drive_bg_1798341412005.jpg',
  connectHero: '/src/assets/images/cinema_connect_hero_1798339930590.jpg',
  emptyLibrary: '/src/assets/images/cinema_empty_library_1798339931809.jpg',
  uploadBanner: '/src/assets/images/cinema_upload_banner_1798339931890.jpg',
  posterFallbackA: '/src/assets/images/cinema_poster_fallback_a_1798339931199.jpg',
  posterFallbackB: '/src/assets/images/cinema_poster_fallback_b_1798339932294.jpg',
} as const;

export function getFallbackPoster(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % 2 === 0 ? CINEMA_ASSETS.posterFallbackA : CINEMA_ASSETS.posterFallbackB;
}
