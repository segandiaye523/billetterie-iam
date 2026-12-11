import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { AuthService } from './auth.service';

/**
 * - Ajoute le Bearer token uniquement pour les appels à notre API (/api/...)
 * - 401 : session expirée -> reconnexion ; 403 : page "accès refusé"
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  const isApiCall = req.url.startsWith('/api/');
  const token = isApiCall ? auth.accessToken() : null;
  const request = token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;

  return next(request).pipe(
    catchError((err: unknown) => {
      if (isApiCall && err instanceof HttpErrorResponse) {
        if (err.status === 401 && auth.isLoggedIn()) auth.login();
        if (err.status === 403) router.navigate(['/acces-refuse']);
      }
      return throwError(() => err);
    }),
  );
};
