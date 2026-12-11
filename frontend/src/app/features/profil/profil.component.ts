import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ApiService, messageErreur } from '../../core/api/api.service';
import { ProfilUtilisateurVue } from '../../core/api/models';

const ROLES_TECHNIQUES = new Set([
  'offline_access',
  'uma_authorization',
  'default-roles-billetterie',
]);

@Component({
  selector: 'app-profil',
  template: `
    <section class="carte entete-profil">
      <div>
        <h1>Mon profil & Sécurité IAM</h1>
        <p>
          Identité fédérée vérifiée par l’API via votre jeton OIDC Keycloak (<code>GET /api/me</code>).
        </p>
      </div>
      <button type="button" class="secondaire" [disabled]="chargement()" (click)="charger()">
        {{ chargement() ? '⏳ Chargement…' : '↻ Actualiser' }}
      </button>
    </section>

    @if (erreur()) {
      <section class="carte banniere-erreur" role="alert">⚠️ {{ erreur() }}</section>
    }

    @if (chargement() && !profil()) {
      <section class="carte">Chargement de votre profil sécurisé…</section>
    } @else {
      @if (profil(); as p) {
        <section class="carte carte-identite">
        <div class="identite-haut">
          <div class="avatar" aria-hidden="true">{{ initiales(p) }}</div>
          <div class="identite-titres">
            <h2>{{ p.nomComplet || p.username }}</h2>
            <p class="identite-username">&#64;{{ p.username }}</p>
          </div>
        </div>

        <dl class="grille-attributs">
          <div class="attribut">
            <dt>Nom complet</dt>
            <dd>{{ p.nomComplet || 'Non renseigné' }}</dd>
          </div>
          <div class="attribut">
            <dt>Nom d’utilisateur</dt>
            <dd><strong>{{ p.username }}</strong></dd>
          </div>
          <div class="attribut">
            <dt>Adresse e-mail</dt>
            <dd>{{ p.email || 'Non renseignée' }}</dd>
          </div>
          <div class="attribut">
            <dt>Identifiant Keycloak (<code>sub</code>)</dt>
            <dd><code class="code-sub">{{ p.id }}</code></dd>
          </div>
        </dl>

        <div class="bloc-roles">
          <span class="etiquette-section">Rôles RBAC actifs</span>
          <div class="liste-roles">
            @for (role of rolesAffiches(); track role) {
              <span class="badge-role" [class]="'badge-role role-' + role.toLowerCase()">
                {{ role }}
                @if (role === 'ADMIN' || role === 'ORGANISATEUR') {
                  <small title="Compte à privilèges soumis au MFA TOTP obligatoire">🔐 MFA</small>
                }
              </span>
            } @empty {
              <span class="aucun-role">Aucun rôle métier attribué</span>
            }
          </div>
        </div>
      </section>

      <section class="carte carte-protection">
        <div class="protection-entete">
          <span class="icone-bouclier" aria-hidden="true">🔒</span>
          <div>
            <h2>Protection des données personnelles & Chiffrement</h2>
            <p>
              Vos données personnelles sensibles traitées par la billetterie (coordonnées de paiement
              Mobile Money Wave / Orange Money et métadonnées associées dans le journal d’audit) sont
              protégées au repos en base PostgreSQL par chiffrement authentifié
              <strong>AES-256-GCM</strong> (vecteur d’initialisation unique de 96 bits par entrée).
            </p>
          </div>
        </div>

        <div class="piliers-securite">
          <div class="pilier">
            <strong>🔐 Chiffrement en base</strong>
            <span>AES-256-GCM authentifié sur les PII et traces sensibles</span>
          </div>
          <div class="pilier">
            <strong>🪪 Authentification SSO</strong>
            <span>OpenID Connect + PKCE délégué au serveur Keycloak</span>
          </div>
          <div class="pilier">
            <strong>🛡️ Double facteur (TOTP)</strong>
            <span>
              @if (estComptePrivilegie()) {
                Obligatoire sur votre profil privilégié (ORGANISATEUR / ADMIN)
              } @else {
                Activé à la demande via FreeOTP / Google Authenticator
              }
            </span>
          </div>
        </div>
      </section>

      <section class="carte carte-actions-iam">
        <h2>Autonomie & Sécurité du compte (Keycloak Account Console)</h2>
        <p class="description-actions">
          Gérez directement vos facteurs d’authentification (mot de passe, application TOTP) et
          contrôlez ou révoquez vos appareils connectés depuis votre espace personnel Keycloak.
        </p>
        <div class="boutons-iam">
          <a class="btn" href="/auth/realms/billetterie/account/">
            🔐 Gérer mon mot de passe & MFA (TOTP)
          </a>
          <a class="btn secondaire" href="/auth/realms/billetterie/account/">
            📱 Gérer mes sessions actives
          </a>
        </div>
      </section>
      }
    }
  `,
  styles: `
    .entete-profil {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      flex-wrap: wrap;
    }
    .entete-profil h1 { margin: 0 0 6px; font-size: 1.45rem; }
    .entete-profil p { margin: 0; color: #52606d; }

    .banniere-erreur {
      background: #fef2f2;
      border-color: #fca5a5;
      color: #991b1b;
      font-weight: 600;
    }

    .identite-haut {
      display: flex;
      align-items: center;
      gap: 16px;
      padding-bottom: 16px;
      border-bottom: 1px solid var(--bord);
      margin-bottom: 16px;
    }
    .avatar {
      width: 54px;
      height: 54px;
      border-radius: 50%;
      background: linear-gradient(135deg, #00853f, #059669);
      color: #fff;
      font-weight: 700;
      font-size: 1.2rem;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .identite-titres h2 { margin: 0 0 2px; font-size: 1.25rem; }
    .identite-username { margin: 0; color: #64748b; font-size: 14px; font-weight: 500; }

    .grille-attributs {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
      gap: 14px;
      margin: 0 0 18px;
    }
    .attribut {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 12px 14px;
    }
    .attribut dt {
      font-size: 12px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      color: #64748b;
      margin-bottom: 4px;
    }
    .attribut dd {
      margin: 0;
      font-size: 14.5px;
      color: var(--texte);
      word-break: break-all;
    }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 12.5px;
      background: #eef2f6;
      padding: 2px 6px;
      border-radius: 4px;
      color: #334e68;
    }
    .code-sub { background: #e2e8f0; color: #1e293b; }

    .bloc-roles {
      padding-top: 14px;
      border-top: 1px solid var(--bord);
    }
    .etiquette-section {
      display: block;
      font-size: 12px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      color: #64748b;
      margin-bottom: 8px;
    }
    .liste-roles { display: flex; gap: 8px; flex-wrap: wrap; }
    .badge-role {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 12px;
      border-radius: 999px;
      font-size: 12.5px;
      font-weight: 700;
      background: #e2e8f0;
      color: #334155;
    }
    .badge-role small { font-size: 11px; font-weight: 600; opacity: 0.9; }
    .role-client { background: #dcfce7; color: #166534; }
    .role-organisateur { background: #dbeafe; color: #1e40af; }
    .role-controleur { background: #fef3c7; color: #92400e; }
    .role-admin { background: #ede9fe; color: #5b21b6; }
    .aucun-role { font-size: 13.5px; color: #64748b; }

    .carte-protection {
      background: #f0f9ff;
      border-color: #bae6fd;
      border-left: 4px solid #0284c7;
    }
    .protection-entete {
      display: flex;
      align-items: flex-start;
      gap: 14px;
      margin-bottom: 14px;
    }
    .icone-bouclier { font-size: 1.7rem; line-height: 1; }
    .protection-entete h2 { margin: 0 0 6px; font-size: 1.12rem; color: #0c4a6e; }
    .protection-entete p { margin: 0; font-size: 13.5px; color: #1e3a5f; line-height: 1.5; }

    .piliers-securite {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 10px;
    }
    .pilier {
      background: #fff;
      border: 1px solid #bae6fd;
      border-radius: 8px;
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .pilier strong { font-size: 13px; color: #0c4a6e; }
    .pilier span { font-size: 12.5px; color: #475569; line-height: 1.35; }

    .carte-actions-iam h2 { margin: 0 0 6px; font-size: 1.12rem; }
    .description-actions {
      margin: 0 0 14px;
      font-size: 13.5px;
      color: #52606d;
      line-height: 1.45;
    }
    .boutons-iam {
      display: flex;
      gap: 12px;
      flex-wrap: wrap;
    }
    a.btn {
      text-decoration: none;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-weight: 600;
    }
    a.btn.secondaire {
      background: #fff;
      color: var(--vert);
      border: 1px solid var(--vert);
    }
    button:disabled { opacity: 0.6; cursor: not-allowed; }
  `,
})
export class ProfilComponent implements OnInit {
  private readonly api = inject(ApiService);

  protected readonly profil = signal<ProfilUtilisateurVue | null>(null);
  protected readonly chargement = signal(true);
  protected readonly erreur = signal<string | null>(null);

  protected readonly rolesAffiches = computed<string[]>(() => {
    const p = this.profil();
    if (!p) return [];
    const filtres = p.roles.filter(
      (r) => !ROLES_TECHNIQUES.has(r) && !r.startsWith('SCOPE_'),
    );
    return filtres.length > 0 ? filtres : p.roles;
  });

  protected readonly estComptePrivilegie = computed(() => {
    const roles = this.rolesAffiches();
    return roles.includes('ADMIN') || roles.includes('ORGANISATEUR');
  });

  ngOnInit(): void {
    this.charger();
  }

  protected charger(): void {
    this.erreur.set(null);
    this.chargement.set(true);
    this.api.monProfil().subscribe({
      next: (donnees) => {
        this.profil.set(donnees);
        this.chargement.set(false);
      },
      error: (err: unknown) => {
        this.chargement.set(false);
        this.erreur.set(messageErreur(err, 'Impossible de charger votre profil'));
      },
    });
  }

  protected initiales(p: ProfilUtilisateurVue): string {
    const source = (p.nomComplet || p.username || '?').trim();
    const parties = source.split(/\s+/).filter(Boolean);
    if (parties.length >= 2) {
      return (parties[0][0] + parties[1][0]).toUpperCase();
    }
    return source.slice(0, 2).toUpperCase();
  }
}
