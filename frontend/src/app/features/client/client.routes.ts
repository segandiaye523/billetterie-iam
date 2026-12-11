import { Routes } from '@angular/router';

export const CLIENT_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () => import('./pages/mes-billets.component').then((m) => m.MesBilletsComponent),
    title: 'Mes réservations & billets',
  },
  {
    path: 'reservations/:id',
    loadComponent: () =>
      import('./pages/reservation-detail.component').then((m) => m.ReservationDetailComponent),
    title: 'Détail de la réservation',
  },
];
