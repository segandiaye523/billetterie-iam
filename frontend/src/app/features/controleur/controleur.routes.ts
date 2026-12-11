import { Routes } from '@angular/router';

export const CONTROLEUR_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () => import('./pages/scan.component').then((m) => m.ScanComponent),
    title: 'Contrôle des billets',
  },
];
