import { Routes } from '@angular/router';

export const ADMIN_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/admin-accueil.component').then((m) => m.AdminAccueilComponent),
    title: 'Administration & Audit IAM',
  },
];
