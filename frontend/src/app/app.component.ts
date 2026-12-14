import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from './core/auth/auth.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <div class="ruban-tricolore" aria-hidden="true">
      <span class="t-vert"></span>
      <span class="t-jaune"></span>
      <span class="t-rouge"></span>
    </div>

    <header class="barre-nav">
      <div class="nav-interne">
        <a routerLink="/" class="marque">
          <span class="marque-icone">★</span>
          <span class="marque-texte">
            <span class="marque-titre">
              Billetterie Sénégal
              <small class="badge-iam">IAM Sécurisé</small>
            </span>
            <span class="marque-sous">Tous vos événements · Galas, Conférences, Culture &amp; Sport</span>
          </span>
        </a>

        <nav aria-label="Navigation principale">
          <a routerLink="/" routerLinkActive="actif" [routerLinkActiveOptions]="{ exact: true }">Catalogue</a>
          <a routerLink="/partenaires" routerLinkActive="actif">Partenaires</a>
          @if (auth.hasRole('CLIENT')) {
            <a routerLink="/client" routerLinkActive="actif">Mes billets</a>
          }
          @if (auth.hasRole('ORGANISATEUR')) {
            <a routerLink="/organisateur" routerLinkActive="actif">Organisateur</a>
          }
          @if (auth.hasRole('CONTROLEUR')) {
            <a routerLink="/controleur" routerLinkActive="actif">Contrôle QR</a>
          }
          @if (auth.hasRole('ADMIN')) {
            <a routerLink="/admin" routerLinkActive="actif">Administration</a>
          }
        </nav>

        <div class="session">
          @if (auth.isLoggedIn()) {
            <a routerLink="/profil" class="puce-utilisateur" title="Mon profil et sécurité IAM">
              <span class="avatar">{{ (auth.username() ?? 'U').slice(0, 2).toUpperCase() }}</span>
              <span class="nom-user">{{ auth.username() }}</span>
            </a>
            <button type="button" class="secondaire" (click)="auth.logout()">Déconnexion</button>
          } @else {
            <button type="button" (click)="auth.login()">Se connecter</button>
          }
        </div>
      </div>
    </header>

    <main><router-outlet /></main>

    <footer class="pied-page">
      <div class="pied-interne">
        <div>
          <strong>Billetterie Sénégal — Plateforme multi-événements sécurisée</strong>
          <p>Galas, conférences académiques, festivals, spectacles, concerts et rencontres sportives · Zéro survente &amp; billets QR RS256.</p>
        </div>
        <a class="pied-lien" routerLink="/partenaires">Nos partenaires · Devenir partenaire →</a>
        <div class="pied-badges">
          <span>🔒 OAuth2 / Keycloak</span>
          <span>⚡ Temps réel SSE</span>
          <span>📱 Wave &amp; Orange Money</span>
        </div>
      </div>
    </footer>
  `,
  styles: `
    .ruban-tricolore {
      display: flex;
      height: 4px;
      width: 100%;
    }
    .ruban-tricolore span { flex: 1; }
    .t-vert { background: #00853f; }
    .t-jaune { background: #fdef42; }
    .t-rouge { background: #e31b23; }

    .barre-nav {
      position: sticky;
      top: 0;
      z-index: 40;
      background: rgba(255, 255, 255, 0.94);
      backdrop-filter: blur(10px);
      border-bottom: 1px solid var(--bord);
    }
    .nav-interne {
      max-width: 1160px;
      margin: 0 auto;
      padding: 12px 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 20px;
      flex-wrap: wrap;
    }

    .marque {
      display: flex;
      align-items: center;
      gap: 12px;
      text-decoration: none;
      color: var(--texte);
    }
    .marque-icone {
      width: 38px;
      height: 38px;
      border-radius: 11px;
      background: linear-gradient(135deg, #059669, #047857);
      color: #fff;
      font-size: 18px;
      font-weight: 800;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 4px 10px rgba(5, 150, 105, 0.25);
      flex-shrink: 0;
    }
    .marque-texte {
      display: flex;
      flex-direction: column;
      line-height: 1.2;
    }
    .marque-titre {
      font-weight: 800;
      font-size: 15px;
      letter-spacing: -0.01em;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .badge-iam {
      font-size: 11px;
      font-weight: 700;
      padding: 2px 7px;
      border-radius: 6px;
      background: var(--vert-clair);
      color: var(--vert-fonce);
      border: 1px solid rgba(5, 150, 105, 0.25);
    }
    .marque-sous {
      font-size: 12px;
      color: var(--texte-secondaire);
      margin-top: 2px;
    }

    nav {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    nav a {
      text-decoration: none;
      color: var(--texte-secondaire);
      font-size: 13.5px;
      font-weight: 600;
      padding: 7px 12px;
      border-radius: 9px;
      transition: all 0.15s ease;
    }
    nav a:hover {
      color: var(--texte);
      background: #f1f5f9;
    }
    nav a.actif {
      color: var(--vert-fonce);
      background: var(--vert-clair);
    }

    .session {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .puce-utilisateur {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 4px 11px 4px 5px;
      border-radius: 999px;
      background: #f8fafc;
      border: 1px solid var(--bord);
      text-decoration: none;
      color: var(--texte);
      font-size: 13px;
      font-weight: 600;
    }
    .puce-utilisateur:hover {
      border-color: var(--vert);
    }
    .avatar {
      width: 26px;
      height: 26px;
      border-radius: 999px;
      background: rgba(5, 150, 105, 0.14);
      color: var(--vert-fonce);
      font-size: 11px;
      font-weight: 800;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    .pied-page {
      border-top: 1px solid var(--bord);
      background: #fff;
      padding: 20px;
      margin-top: 24px;
    }
    .pied-interne {
      max-width: 1160px;
      margin: 0 auto;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      flex-wrap: wrap;
      font-size: 12.5px;
      color: var(--texte-secondaire);
    }
    .pied-interne strong {
      color: var(--texte);
      display: block;
      margin-bottom: 2px;
    }
    .pied-interne p { margin: 0; }
    .pied-lien { font-weight: 700; text-decoration: none; font-size: 13px; }
    .pied-lien:hover { text-decoration: underline; }
    .pied-badges {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }
    .pied-badges span {
      padding: 4px 10px;
      border-radius: 999px;
      background: #f8fafc;
      border: 1px solid var(--bord);
      font-weight: 600;
      font-size: 12px;
    }

    @media (max-width: 720px) {
      .marque-sous { display: none; }
    }
  `,
})
export class AppComponent {
  protected readonly auth = inject(AuthService);
}
