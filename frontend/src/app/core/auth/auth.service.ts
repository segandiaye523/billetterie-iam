import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { OAuthService } from 'angular-oauth2-oidc';
import { authConfig } from './auth.config';

export type Role = 'CLIENT' | 'ORGANISATEUR' | 'CONTROLEUR' | 'ADMIN';

interface AccessTokenClaims {
  sub?: string;
  preferred_username?: string;
  realm_access?: { roles?: string[] };
}

/**
 * Façade autour d'angular-oauth2-oidc.
 * NB : les rôles lus ici servent uniquement à l'UX (menus, guards) ;
 * l'autorisation réelle est toujours vérifiée par l'API.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly oauth = inject(OAuthService);
  private readonly router = inject(Router);

  private readonly claims = signal<AccessTokenClaims | null>(null);

  readonly isLoggedIn = computed(() => this.claims() !== null);
  readonly username = computed(() => this.claims()?.preferred_username ?? null);
  readonly roles = computed<string[]>(() => this.claims()?.realm_access?.roles ?? []);

  async init(): Promise<void> {
    this.oauth.configure(authConfig);
    this.oauth.events.subscribe(() => this.syncState());
    try {
      await this.oauth.loadDiscoveryDocumentAndTryLogin();
      if (this.oauth.hasValidAccessToken()) {
        this.oauth.setupAutomaticSilentRefresh();
        this.restoreTargetUrl();
      }
    } catch (e) {
      console.error('[auth] Initialisation OIDC impossible', e);
    }
    this.syncState();
  }

  /** Redirige vers Keycloak ; l'URL cible est transmise dans le paramètre "state". */
  login(targetUrl: string = this.router.url): void {
    this.oauth.initCodeFlow(encodeURIComponent(targetUrl));
  }

  logout(): void {
    this.oauth.logOut();
  }

  hasRole(role: Role): boolean {
    return this.roles().includes(role);
  }

  accessToken(): string | null {
    return this.oauth.hasValidAccessToken() ? this.oauth.getAccessToken() : null;
  }

  private syncState(): void {
    const token = this.oauth.hasValidAccessToken() ? this.oauth.getAccessToken() : null;
    this.claims.set(token ? decodeJwtPayload<AccessTokenClaims>(token) : null);
  }

  /** Avant la 1re navigation du Router : on remplace l'URL par la page demandée avant login. */
  private restoreTargetUrl(): void {
    const state = this.oauth.state;
    if (!state) return;
    const target = decodeURIComponent(state);
    // N'accepte que des chemins internes (pas de redirection ouverte)
    if (target.startsWith('/') && !target.startsWith('//')) {
      window.history.replaceState(null, '', target);
    }
  }
}

function decodeJwtPayload<T>(jwt: string): T | null {
  try {
    const payload = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = decodeURIComponent(
      atob(payload.padEnd(payload.length + ((4 - (payload.length % 4)) % 4), '='))
        .split('')
        .map((c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0'))
        .join(''),
    );
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}
