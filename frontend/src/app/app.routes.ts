import { Routes } from '@angular/router';
import { authGuard, roleGuard } from './core/auth/auth.guards';

export const routes: Routes = [
  // ---- Visiteur (non connecté) ----
  {
    path: '',
    loadComponent: () => import('./features/public/catalogue.component').then((m) => m.CatalogueComponent),
    title: 'Événements',
  },
  {
    path: 'evenements/:id',
    loadComponent: () =>
      import('./features/public/evenement-detail.component').then((m) => m.EvenementDetailComponent),
    title: 'Plan des places',
  },

  {
    path: 'partenaires',
    loadComponent: () =>
      import('./features/public/partenaires.component').then((m) => m.PartenairesComponent),
    title: 'Nos partenaires',
  },

  {
    path: 'commande/:id',
    loadComponent: () =>
      import('./features/public/commande-invite.component').then((m) => m.CommandeInviteComponent),
    title: 'Ma commande',
  },
  {
    path: 'simulateur-whatsapp',
    loadComponent: () =>
      import('./features/public/simulateur-whatsapp.component').then((m) => m.SimulateurWhatsAppComponent),
    title: 'Simulateur WhatsApp (démo)',
  },

  // ---- Commun aux connectés ----
  {
    path: 'profil',
    canActivate: [authGuard],
    loadComponent: () => import('./features/profil/profil.component').then((m) => m.ProfilComponent),
    title: 'Mon profil',
  },

  // ---- Espaces par rôle (lazy-loaded) ----
  {
    path: 'client',
    canActivate: [roleGuard('CLIENT')],
    loadChildren: () => import('./features/client/client.routes').then((m) => m.CLIENT_ROUTES),
  },
  {
    path: 'organisateur',
    canActivate: [roleGuard('ORGANISATEUR')],
    loadChildren: () => import('./features/organisateur/organisateur.routes').then((m) => m.ORGANISATEUR_ROUTES),
  },
  {
    path: 'controleur',
    canActivate: [roleGuard('CONTROLEUR')],
    loadChildren: () => import('./features/controleur/controleur.routes').then((m) => m.CONTROLEUR_ROUTES),
  },
  {
    path: 'admin',
    canActivate: [roleGuard('ADMIN')],
    loadChildren: () => import('./features/admin/admin.routes').then((m) => m.ADMIN_ROUTES),
  },

  {
    path: 'acces-refuse',
    loadComponent: () => import('./features/public/acces-refuse.component').then((m) => m.AccesRefuseComponent),
    title: 'Accès refusé',
  },
  { path: '**', redirectTo: '' },
];
