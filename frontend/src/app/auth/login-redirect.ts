import { API_BASE } from '../app.config';

let redirecting = false;
const beforeLogin = new Set<() => void>();

/** URL that starts the OIDC login and returns to {@code returnTo} afterwards. */
export function loginUrl(returnTo: string): string {
  return `${API_BASE}/auth/login?returnTo=${encodeURIComponent(returnTo)}`;
}

/**
 * Runs before the page navigates to the login (e.g. a form keeps what was typed): the login reloads
 * the page. Returns the function that removes it again.
 */
export function onBeforeLogin(keep: () => void): () => void {
  beforeLogin.add(keep);
  return () => beforeLogin.delete(keep);
}

/** Full page navigation to the login – only once, even if several requests fail at the same time. */
export function redirectToLogin(location: Location = window.location): void {
  if (redirecting) return;
  redirecting = true;
  for (const keep of beforeLogin) {
    try {
      keep();
    } catch {
      // keeping a draft must not stop the login
    }
  }
  location.assign(loginUrl(location.pathname + location.search));
}
