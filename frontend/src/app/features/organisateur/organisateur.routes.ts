import { Routes } from '@angular/router';

export const ORGANISATEUR_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./pages/dashboard.component').then((m) => m.OrganisateurDashboardComponent),
    title: 'Tableau de bord organisateur',
  },
  {
    path: 'nouveau',
    loadComponent: () =>
      import('./pages/evenement-form.component').then((m) => m.EvenementFormComponent),
    title: 'Nouvel événement',
  },
  {
    path: 'editer/:id',
    loadComponent: () =>
      import('./pages/evenement-form.component').then((m) => m.EvenementFormComponent),
    title: 'Modifier un événement',
  },
  {
    path: 'evenements/:id/billets',
    loadComponent: () =>
      import('./pages/evenement-billets.component').then((m) => m.EvenementBilletsComponent),
    title: 'Billets & remboursements',
  },
];
