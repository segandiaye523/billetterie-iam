import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService, Role } from './auth.service';

/** Exige une session ; sinon redirige vers Keycloak puis revient sur la page demandée. */
export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  if (auth.isLoggedIn()) return true;
  auth.login(state.url);
  return false;
};

/** Exige au moins un des rôles donnés (UX uniquement : l'API revérifie). */
export const roleGuard =
  (...roles: Role[]): CanActivateFn =>
  (_route, state) => {
    const auth = inject(AuthService);
    const router = inject(Router);
    if (!auth.isLoggedIn()) {
      auth.login(state.url);
      return false;
    }
    return roles.some((r) => auth.hasRole(r)) ? true : router.createUrlTree(['/acces-refuse']);
  };
