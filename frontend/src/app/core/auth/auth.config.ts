import { AuthConfig } from 'angular-oauth2-oidc';

const origin = window.location.origin; // ex. https://localhost (même origine que Keycloak via Nginx)

/**
 * Authorization Code Flow + PKCE (S256), client public.
 * Aucun secret côté navigateur ; les tokens sont stockés en sessionStorage
 * (portée onglet) et l'access token a une durée de vie courte (5 min).
 */
export const authConfig: AuthConfig = {
  issuer: `${origin}/auth/realms/billetterie`,
  clientId: 'billetterie-frontend',
  responseType: 'code',
  scope: 'openid profile email',
  redirectUri: `${origin}/`,
  postLogoutRedirectUri: `${origin}/`,
  requireHttps: true,
  useSilentRefresh: false,        // renouvellement via refresh token
  sessionChecksEnabled: false,
  showDebugInformation: false,
  timeoutFactor: 0.75,            // refresh à 75 % de la durée de vie du token
};
