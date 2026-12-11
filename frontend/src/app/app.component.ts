import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from './core/auth/auth.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <header>
      <a routerLink="/" class="logo">🎟️ Billetterie Sénégal</a>
      <nav>
        <a routerLink="/" routerLinkActive="actif" [routerLinkActiveOptions]="{ exact: true }">Événements</a>
        @if (auth.hasRole('CLIENT')) { <a routerLink="/client" routerLinkActive="actif">Mes billets</a> }
        @if (auth.hasRole('ORGANISATEUR')) { <a routerLink="/organisateur" routerLinkActive="actif">Organisateur</a> }
        @if (auth.hasRole('CONTROLEUR')) { <a routerLink="/controleur" routerLinkActive="actif">Contrôle</a> }
        @if (auth.hasRole('ADMIN')) { <a routerLink="/admin" routerLinkActive="actif">Administration</a> }
      </nav>
      <div class="session">
        @if (auth.isLoggedIn()) {
          <a routerLink="/profil">{{ auth.username() }}</a>
          <button class="secondaire" (click)="auth.logout()">Déconnexion</button>
        } @else {
          <button (click)="auth.login()">Se connecter</button>
        }
      </div>
    </header>
    <main><router-outlet /></main>
  `,
  styles: `
    header {
      display: flex; align-items: center; gap: 24px;
      padding: 12px 24px; background: #fff; border-bottom: 3px solid var(--vert);
    }
    .logo { font-weight: 700; text-decoration: none; color: var(--texte); }
    nav { display: flex; gap: 16px; flex: 1; }
    nav a { text-decoration: none; color: var(--texte); padding: 4px 0; }
    nav a.actif { color: var(--vert); border-bottom: 2px solid var(--vert); }
    .session { display: flex; align-items: center; gap: 12px; }
  `,
})
export class AppComponent {
  protected readonly auth = inject(AuthService);
}
