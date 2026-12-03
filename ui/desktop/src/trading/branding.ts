/** Central product branding for the WealthAgent distribution of goose. */
export const APP_NAME = 'WealthAgent';
export const APP_TAGLINE = 'Local-first AI trading desk';
export const APP_TAGLINE_AR = 'مكتب تداول ذكي يعمل محلياً';

/** True when the renderer runs in the browser preview (no Electron, no agent backend). */
export function isBrowserPreview(): boolean {
  try {
    return Boolean(window.appConfig?.get('WEALTHAGENT_PREVIEW'));
  } catch {
    return false;
  }
}
