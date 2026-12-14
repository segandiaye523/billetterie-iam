import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { forkJoin } from 'rxjs';
import { ApiService, messageErreur } from '../../../core/api/api.service';
import { AuditEntryVue, ResultatAudit, UtilisateurAdminVue } from '../../../core/api/models';
import { Role } from '../../../core/auth/auth.service';
import { BadgeStatutComponent } from '../../../shared/badge-statut.component';
import { AdminSponsorsComponent } from './admin-sponsors.component';

type OngletAdmin = 'audit' | 'utilisateurs' | 'sponsors';

const ACTIONS_AUDIT: readonly string[] = [
  'CONNEXION',
  'PAIEMENT_INITIE',
  'PAIEMENT_CONFIRME',
  'PAIEMENT_ECHEC',
  'BILLET_SCANNE',
  'REMBOURSEMENT_DEMANDE',
  'REMBOURSEMENT_APPROUVE',
  'REMBOURSEMENT_REFUSE',
  'EVENEMENT_CREE',
  'EVENEMENT_PUBLIE',
  'EVENEMENT_ANNULE',
  'CHANGEMENT_ROLE',
  'REVOCATION_SESSION',
  'SPONSOR_CREE',
  'SPONSOR_MODIFIE',
  'SPONSOR_SUPPRIME',
];

const ROLES_DISPONIBLES: readonly Role[] = ['CLIENT', 'ORGANISATEUR', 'CONTROLEUR', 'ADMIN'];

@Component({
  selector: 'app-admin-accueil',
  imports: [FormsModule, DatePipe, BadgeStatutComponent, AdminSponsorsComponent],
  template: `
    <section class="carte entete">
      <div>
        <h1>Administration & Supervision IAM</h1>
        <p>
          Supervisez le journal d’audit immuable (avec déchiffrement à la volée des PII
          <strong>AES-256-GCM</strong>), gérez les rôles RBAC, l’obligation MFA TOTP et les sessions Keycloak.
        </p>
      </div>
      <div class="entete-actions">
        <a
          class="btn secondaire"
          href="/auth/admin/billetterie/console/"
          target="_blank"
          rel="noopener noreferrer"
        >
          🔑 Console Keycloak ↗
        </a>
      </div>
    </section>

    <nav class="onglets" aria-label="Sections administration">
      <button
        type="button"
        class="onglet"
        [class.actif]="onglet() === 'audit'"
        (click)="changerOnglet('audit')"
      >
        📜 Journal d'audit & Sécurité ({{ entreesAudit().length }})
      </button>
      <button
        type="button"
        class="onglet"
        [class.actif]="onglet() === 'utilisateurs'"
        (click)="changerOnglet('utilisateurs')"
      >
        👥 Utilisateurs, Rôles & MFA ({{ utilisateurs().length }})
      </button>
      <button
        type="button"
        class="onglet"
        [class.actif]="onglet() === 'sponsors'"
        (click)="changerOnglet('sponsors')"
      >
        🤝 Sponsors & partenaires
      </button>
    </nav>

    @if (erreur()) {
      <section class="carte banniere-erreur" role="alert">⚠️ {{ erreur() }}</section>
    }
    @if (confirmation()) {
      <section class="carte confirmation" role="status">✅ {{ confirmation() }}</section>
    }

    @if (onglet() === 'sponsors') {
      <app-admin-sponsors />
    } @else if (onglet() === 'audit') {
      <section class="grille-kpi" aria-label="Indicateurs du journal d'audit">
        <div class="carte kpi">
          <span class="kpi-label">Événements audités</span>
          <strong class="kpi-valeur">{{ entreesAudit().length }}</strong>
          <span class="kpi-sous">Fenêtre actuelle (max 150)</span>
        </div>
        <div class="carte kpi kpi-succes">
          <span class="kpi-label">Opérations en succès</span>
          <strong class="kpi-valeur">{{ nbSuccesAudit() }}</strong>
          <span class="kpi-sous">Exécutées et tracées</span>
        </div>
        <div class="carte kpi" [class.kpi-alerte]="nbRefusesOuEchecsAudit() > 0">
          <span class="kpi-label">Tentatives refusées / échecs</span>
          <strong class="kpi-valeur">
            {{ nbRefusesOuEchecsAudit() }}
            @if (nbRefusesOuEchecsAudit() > 0) {
              <span class="pastille-alerte">{{ nbRefusesAudit() }} refus · {{ nbEchecsAudit() }} échecs</span>
            }
          </strong>
          <span class="kpi-sous">Contrôles RBAC, fraude & erreurs</span>
        </div>
        <div class="carte kpi kpi-chiffre">
          <span class="kpi-label">PII chiffrées AES-256-GCM</span>
          <strong class="kpi-valeur">🔒 {{ nbChiffreesAesAudit() }}</strong>
          <span class="kpi-sous">Chiffrement authentifié en base</span>
        </div>
      </section>

      <section class="carte barre-filtres">
        <form class="filtres-form" (ngSubmit)="chargerAudit()">
          <label class="champ-filtre">
            <span>Action</span>
            <select
              name="action"
              [ngModel]="filtreAction"
              (ngModelChange)="changerFiltreAction($event)"
            >
              <option value="">Toutes les actions</option>
              @for (act of actionsDisponibles; track act) {
                <option [value]="act">{{ act }}</option>
              }
            </select>
          </label>

          <label class="champ-filtre">
            <span>Résultat</span>
            <select
              name="resultat"
              [ngModel]="filtreResultat"
              (ngModelChange)="changerFiltreResultat($event)"
            >
              <option value="">Tous</option>
              <option value="SUCCES">SUCCES</option>
              <option value="REFUSE">REFUSE</option>
              <option value="ECHEC">ECHEC</option>
            </select>
          </label>

          <label class="champ-filtre champ-recherche">
            <span>Recherche</span>
            <input
              type="search"
              name="q"
              [(ngModel)]="filtreRecherche"
              placeholder="Acteur, résumé, cible, identifiant…"
            />
          </label>

          <div class="filtres-boutons">
            <button type="submit" [disabled]="chargementAudit()">
              {{ chargementAudit() ? '⏳ Chargement…' : '↻ Actualiser' }}
            </button>
            @if (filtresActifs()) {
              <button type="button" class="secondaire" (click)="reinitialiserFiltres()">
                Réinitialiser
              </button>
            }
          </div>
        </form>
      </section>

      @if (chargementAudit() && entreesAudit().length === 0) {
        <section class="carte">Chargement du journal d’audit…</section>
      } @else if (entreesAudit().length === 0) {
        <section class="carte vide">
          <p>Aucune entrée d’audit ne correspond aux filtres sélectionnés.</p>
        </section>
      } @else {
        <section class="carte table-conteneur">
          <div class="table-entete">
            <h2>Traces d’audit ({{ entreesAudit().length }})</h2>
            @if (nbAvecDetailsAudit() > 0) {
              <button type="button" class="secondaire btn-petit" (click)="basculerTousLesDetails()">
                {{ tousDetailsOuverts() ? 'Masquer tous les détails' : '🔑 Déplier tous les détails sensibles' }}
              </button>
            }
          </div>

          <div class="table-scroll">
            <table class="table-admin">
              <thead>
                <tr>
                  <th>Horodatage</th>
                  <th>Action</th>
                  <th>Acteur</th>
                  <th>Cible</th>
                  <th>Résultat</th>
                  <th>Résumé & Détails déchiffrés</th>
                </tr>
              </thead>
              <tbody>
                @for (entree of entreesAudit(); track entree.id) {
                  <tr [class.ligne-alerte]="entree.resultat !== 'SUCCES'">
                    <td class="col-date">
                      <strong>{{ entree.createdAt | date: 'dd/MM/yyyy' }}</strong>
                      <span>{{ entree.createdAt | date: 'HH:mm:ss' }}</span>
                    </td>
                    <td>
                      <span class="badge-action" [class]="'badge-action ' + categorieAction(entree.action)">
                        {{ entree.action }}
                      </span>
                    </td>
                    <td>
                      <div class="cellule-acteur">
                        <strong>{{ entree.acteurUsername || 'Système / Anonyme' }}</strong>
                        @if (entree.acteurId) {
                          <code [title]="entree.acteurId">{{ idCourt(entree.acteurId) }}</code>
                        }
                      </div>
                    </td>
                    <td>
                      <div class="cellule-cible">
                        <span class="type-cible">{{ entree.cibleType }}</span>
                        @if (entree.cibleId) {
                          <code [title]="entree.cibleId">{{ idCourt(entree.cibleId) }}</code>
                        }
                      </div>
                    </td>
                    <td>
                      <app-badge-statut
                        [statut]="entree.resultat"
                        [texte]="libelleResultatAudit(entree.resultat)"
                      />
                    </td>
                    <td class="col-resume">
                      <div class="resume-ligne">
                        <span>{{ entree.resume }}</span>
                        @if (entree.chiffreEnBase) {
                          <span
                            class="badge-aes"
                            title="Les données personnelles associées sont chiffrées en base PostgreSQL avec AES-256-GCM"
                          >
                            🔒 Stocké chiffré AES-256-GCM
                          </span>
                        }
                      </div>

                      @if (entree.detailsDechiffres) {
                        <div class="zone-details">
                          <button
                            type="button"
                            class="btn-lien-details"
                            (click)="basculerDetails(entree.id)"
                          >
                            {{ estDetailOuvert(entree.id) ? '▾ Masquer les détails déchiffrés' : '▸ Afficher les détails sensibles déchiffrés' }}
                          </button>

                          @if (estDetailOuvert(entree.id)) {
                            <div class="encadre-details">
                              @if (entree.chiffreEnBase) {
                                <div class="encadre-details-entete">
                                  <span>🔓 Données déchiffrées à la volée (accès réservé ADMIN)</span>
                                  <span class="badge-aes">🔒 Stocké chiffré AES-256-GCM</span>
                                </div>
                              }
                              <pre class="pre-details">{{ formaterDetails(entree.detailsDechiffres) }}</pre>
                            </div>
                          }
                        </div>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      }
    } @else {
      <section class="carte note-pedagogique">
        <div class="note-contenu">
          <div>
            <strong>🛡️ Politique IAM & MFA adaptatif (F18 / F19 / F20)</strong>
            <p>
              Attribuer le rôle <code>ORGANISATEUR</code> ou <code>ADMIN</code> active automatiquement
              l’obligation de <strong>MFA TOTP</strong> dans Keycloak (action requise
              <code>CONFIGURE_TOTP</code> si non configuré) et écrit une trace immuable
              <code>CHANGEMENT_ROLE</code> dans le journal d’audit.
            </p>
          </div>
          <div class="note-actions">
            <a
              class="btn secondaire"
              href="/auth/admin/billetterie/console/"
              target="_blank"
              rel="noopener noreferrer"
            >
              Console Keycloak complète ↗
            </a>
            <button type="button" [disabled]="chargementUtilisateurs()" (click)="chargerUtilisateurs()">
              {{ chargementUtilisateurs() ? '⏳ Chargement…' : '↻ Actualiser' }}
            </button>
          </div>
        </div>
      </section>

      @if (chargementUtilisateurs() && utilisateurs().length === 0) {
        <section class="carte">Chargement des comptes Keycloak…</section>
      } @else if (utilisateurs().length === 0) {
        <section class="carte vide">
          <p>Aucun utilisateur trouvé dans le realm Keycloak.</p>
        </section>
      } @else {
        <section class="carte table-conteneur">
          <div class="table-entete">
            <h2>Comptes du realm « billetterie » ({{ utilisateurs().length }})</h2>
          </div>

          <div class="table-scroll">
            <table class="table-admin">
              <thead>
                <tr>
                  <th>Utilisateur</th>
                  <th>Statut MFA (TOTP)</th>
                  <th>Rôles RBAC</th>
                  <th>Actions IAM</th>
                </tr>
              </thead>
              <tbody>
                @for (u of utilisateurs(); track u.id) {
                  <tr>
                    <td>
                      <div class="cellule-utilisateur">
                        <div class="utilisateur-identifiant">
                          <strong>{{ u.username }}</strong>
                          @if (!u.actif) {
                            <span class="badge-inactif">Désactivé</span>
                          }
                        </div>
                        @if (nomComplet(u)) {
                          <span class="utilisateur-nom">{{ nomComplet(u) }}</span>
                        }
                        <span class="utilisateur-email">{{ u.email || 'Sans adresse e-mail' }}</span>
                        <code class="utilisateur-sub" [title]="u.id">{{ idCourt(u.id) }}</code>
                      </div>
                    </td>

                    <td>
                      @if (u.mfaConfigure) {
                        <span class="badge-mfa mfa-actif">✅ TOTP actif</span>
                      } @else if (u.mfaEnAttenteConfiguration) {
                        <span class="badge-mfa mfa-attente">
                          ⏳ TOTP requis à la prochaine connexion
                        </span>
                      } @else {
                        <span class="badge-mfa mfa-optionnel">— Optionnel</span>
                      }
                    </td>

                    <td>
                      <div class="grille-roles" role="group" [attr.aria-label]="'Rôles de ' + u.username">
                        @for (role of rolesDisponibles; track role) {
                          <label
                            class="role-toggle"
                            [class.coche]="aRoleSelectionne(u.id, role)"
                            [class.role-sensible]="role === 'ORGANISATEUR' || role === 'ADMIN'"
                          >
                            <input
                              type="checkbox"
                              [checked]="aRoleSelectionne(u.id, role)"
                              (change)="basculerRole(u.id, role)"
                            />
                            <span>
                              {{ role }}
                              @if (role === 'ORGANISATEUR' || role === 'ADMIN') {
                                <small title="Rôle privilégié : impose le MFA TOTP">🔐</small>
                              }
                            </span>
                          </label>
                        }
                      </div>
                      @if (activeraMfaObligatoire(u)) {
                        <p class="indice-mfa">
                          ⚡ L’enregistrement activera le MFA TOTP obligatoire pour ce compte.
                        </p>
                      }
                    </td>

                    <td>
                      <div class="actions-utilisateur">
                        <button
                          type="button"
                          [class.secondaire]="!aModificationsRoles(u)"
                          [disabled]="sauvegardeRolesId() === u.id"
                          (click)="enregistrerRoles(u)"
                        >
                          {{
                            sauvegardeRolesId() === u.id
                              ? '⏳ Enregistrement…'
                              : 'Enregistrer les rôles'
                          }}
                        </button>

                        <button
                          type="button"
                          class="secondaire danger"
                          [disabled]="revocationSessionsId() === u.id"
                          (click)="revoquerSessions(u)"
                        >
                          {{
                            revocationSessionsId() === u.id
                              ? '⏳ Révocation…'
                              : '🔌 Révoquer les sessions'
                          }}
                        </button>

                        @if (dernierRevoqueId() === u.id) {
                          <span class="indice-revoque">✓ Sessions révoquées</span>
                        }
                      </div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      }
    }
  `,
  styles: `
    .entete {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      flex-wrap: wrap;
    }
    .entete h1 { margin: 0 0 6px; font-size: 1.45rem; }
    .entete p { margin: 0; color: #52606d; max-width: 720px; line-height: 1.45; }
    .entete-actions { display: flex; gap: 10px; flex-wrap: wrap; }

    .onglets {
      display: flex;
      gap: 8px;
      margin-bottom: 16px;
      border-bottom: 2px solid var(--bord);
      flex-wrap: wrap;
    }
    .onglet {
      background: transparent;
      color: #52606d;
      border: none;
      border-bottom: 3px solid transparent;
      border-radius: 8px 8px 0 0;
      padding: 10px 18px;
      font-size: 15px;
      font-weight: 600;
      margin-bottom: -2px;
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }
    .onglet:hover { color: var(--texte); background: #eef2f6; }
    .onglet.actif {
      color: var(--vert);
      border-bottom-color: var(--vert);
      background: #fff;
    }

    .banniere-erreur {
      background: #fef2f2;
      border-color: #fca5a5;
      color: #991b1b;
      font-weight: 600;
    }
    .confirmation {
      background: #f0fdf4;
      border-color: #86efac;
      color: #166534;
      font-weight: 600;
    }

    .grille-kpi {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 12px;
      margin-bottom: 16px;
    }
    .kpi {
      margin-bottom: 0;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .kpi-succes { border-left: 4px solid var(--vert); }
    .kpi-alerte { border-left: 4px solid #d97706; background: #fffbeb; }
    .kpi-chiffre { border-left: 4px solid #0284c7; background: #f0f9ff; }
    .kpi-label {
      font-size: 12px;
      color: #52606d;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.03em;
    }
    .kpi-valeur {
      font-size: 1.4rem;
      color: var(--texte);
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .kpi-sous { font-size: 12px; color: #64748b; }
    .pastille-alerte {
      background: #fef3c7;
      color: #92400e;
      border: 1px solid #f59e0b;
      font-size: 11px;
      padding: 2px 8px;
      border-radius: 999px;
      font-weight: 700;
    }

    .barre-filtres { padding: 16px 20px; }
    .filtres-form {
      display: flex;
      gap: 12px;
      align-items: flex-end;
      flex-wrap: wrap;
    }
    .champ-filtre {
      display: flex;
      flex-direction: column;
      gap: 5px;
      font-size: 13px;
      font-weight: 600;
      color: #334e68;
      min-width: 170px;
    }
    .champ-recherche { flex: 1 1 240px; }
    .champ-filtre select,
    .champ-filtre input {
      padding: 8px 10px;
      border: 1px solid var(--bord);
      border-radius: 6px;
      font-size: 14px;
      font-family: inherit;
      background: #fff;
      color: var(--texte);
    }
    .filtres-boutons { display: flex; gap: 8px; flex-wrap: wrap; }

    .table-conteneur { padding: 16px 20px; }
    .table-entete {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
      margin-bottom: 12px;
    }
    .table-entete h2 { margin: 0; font-size: 1.1rem; }
    .btn-petit { padding: 6px 12px; font-size: 13px; }
    .table-scroll { overflow-x: auto; }

    .table-admin {
      width: 100%;
      border-collapse: collapse;
      font-size: 13.5px;
    }
    .table-admin th {
      text-align: left;
      padding: 10px 10px;
      border-bottom: 2px solid var(--bord);
      color: #486581;
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      white-space: nowrap;
    }
    .table-admin td {
      padding: 12px 10px;
      border-bottom: 1px solid #e6ecf1;
      vertical-align: top;
    }
    .table-admin tr:last-child td { border-bottom: none; }
    .ligne-alerte { background: #fffaf5; }

    .col-date {
      white-space: nowrap;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .col-date span { font-size: 12px; color: #64748b; }

    .badge-action {
      display: inline-block;
      padding: 3px 8px;
      border-radius: 6px;
      font-size: 11.5px;
      font-weight: 700;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      background: #e2e8f0;
      color: #334155;
      white-space: nowrap;
    }
    .badge-action.cat-iam { background: #ede9fe; color: #5b21b6; }
    .badge-action.cat-paiement { background: #e0f2fe; color: #075985; }
    .badge-action.cat-billet { background: #dcfce7; color: #166534; }
    .badge-action.cat-remboursement { background: #fef3c7; color: #92400e; }
    .badge-action.cat-evenement { background: #f1f5f9; color: #1e293b; }

    .cellule-acteur,
    .cellule-cible {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .type-cible { font-weight: 600; color: #334e68; font-size: 12.5px; }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 11.5px;
      background: #f1f5f9;
      color: #475569;
      padding: 1px 6px;
      border-radius: 4px;
      width: fit-content;
    }

    .col-resume { min-width: 280px; }
    .resume-ligne {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      line-height: 1.4;
    }
    .badge-aes {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      background: #e0f2fe;
      color: #0c4a6e;
      border: 1px solid #7dd3fc;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11.5px;
      font-weight: 700;
      white-space: nowrap;
    }

    .zone-details { margin-top: 6px; }
    .btn-lien-details {
      background: transparent;
      color: #0369a1;
      border: none;
      padding: 2px 0;
      font-size: 12.5px;
      font-weight: 600;
      text-decoration: underline;
    }
    .btn-lien-details:hover { color: #0c4a6e; }
    .encadre-details {
      margin-top: 6px;
      background: #f8fafc;
      border: 1px solid #bae6fd;
      border-left: 3px solid #0284c7;
      border-radius: 6px;
      padding: 8px 10px;
    }
    .encadre-details-entete {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      font-size: 11.5px;
      font-weight: 600;
      color: #0369a1;
      margin-bottom: 6px;
    }
    .pre-details {
      margin: 0;
      padding: 8px 10px;
      font-size: 12px;
      background: #0f172a;
      color: #e2e8f0;
      border-radius: 4px;
      white-space: pre-wrap;
      word-break: break-word;
    }

    .note-pedagogique {
      background: #f8fafc;
      border-left: 4px solid var(--vert);
    }
    .note-contenu {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      flex-wrap: wrap;
    }
    .note-contenu p {
      margin: 6px 0 0;
      font-size: 13.5px;
      color: #334e68;
      max-width: 720px;
      line-height: 1.45;
    }
    .note-actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }

    .cellule-utilisateur {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .utilisateur-identifiant {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .utilisateur-nom { font-size: 13px; color: #1f2933; font-weight: 500; }
    .utilisateur-email { font-size: 12.5px; color: #64748b; }
    .utilisateur-sub { margin-top: 2px; }
    .badge-inactif {
      background: #fee2e2;
      color: #991b1b;
      font-size: 11px;
      font-weight: 700;
      padding: 1px 7px;
      border-radius: 999px;
    }

    .badge-mfa {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      white-space: nowrap;
    }
    .mfa-actif { background: #dcfce7; color: #166534; }
    .mfa-attente { background: #fef3c7; color: #92400e; border: 1px solid #fcd34d; }
    .mfa-optionnel { background: #f1f5f9; color: #64748b; }

    .grille-roles {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .role-toggle {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 9px;
      border: 1px solid var(--bord);
      border-radius: 6px;
      background: #fff;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      user-select: none;
      transition: border-color 0.15s, background 0.15s;
    }
    .role-toggle:hover { border-color: var(--vert); }
    .role-toggle input { margin: 0; accent-color: var(--vert); cursor: pointer; }
    .role-toggle.coche {
      background: #ecfdf5;
      border-color: var(--vert);
      color: #065f46;
    }
    .role-toggle.role-sensible.coche {
      background: #eff6ff;
      border-color: #2563eb;
      color: #1e40af;
    }
    .indice-mfa {
      margin: 6px 0 0;
      font-size: 12px;
      color: #b45309;
      font-weight: 600;
    }

    .actions-utilisateur {
      display: flex;
      flex-direction: column;
      gap: 6px;
      align-items: flex-start;
    }
    .actions-utilisateur button { white-space: nowrap; font-size: 13px; padding: 6px 12px; }
    .indice-revoque {
      font-size: 12px;
      font-weight: 700;
      color: var(--vert);
    }

    .vide { text-align: center; color: #64748b; padding: 28px 20px; }
    button:disabled { opacity: 0.6; cursor: not-allowed; }
    button.danger { color: var(--rouge); border-color: var(--rouge); }
    a.btn { text-decoration: none; display: inline-flex; align-items: center; }
    a.btn.secondaire { background: #fff; color: var(--vert); border: 1px solid var(--vert); }
  `,
})
export class AdminAccueilComponent implements OnInit {
  private readonly api = inject(ApiService);

  protected readonly actionsDisponibles = ACTIONS_AUDIT;
  protected readonly rolesDisponibles = ROLES_DISPONIBLES;

  protected readonly onglet = signal<OngletAdmin>('audit');
  protected readonly entreesAudit = signal<AuditEntryVue[]>([]);
  protected readonly utilisateurs = signal<UtilisateurAdminVue[]>([]);

  protected readonly chargementAudit = signal(true);
  protected readonly chargementUtilisateurs = signal(true);
  protected readonly erreur = signal<string | null>(null);
  protected readonly confirmation = signal<string | null>(null);

  protected readonly sauvegardeRolesId = signal<string | null>(null);
  protected readonly revocationSessionsId = signal<string | null>(null);
  protected readonly dernierRevoqueId = signal<string | null>(null);

  protected filtreAction = '';
  protected filtreResultat = '';
  protected filtreRecherche = '';

  private readonly rolesSelectionnes = signal<Record<string, string[]>>({});
  private readonly detailsOuverts = signal<Record<string, boolean>>({});

  protected readonly nbSuccesAudit = computed(
    () => this.entreesAudit().filter((e) => e.resultat === 'SUCCES').length,
  );
  protected readonly nbRefusesAudit = computed(
    () => this.entreesAudit().filter((e) => e.resultat === 'REFUSE').length,
  );
  protected readonly nbEchecsAudit = computed(
    () => this.entreesAudit().filter((e) => e.resultat === 'ECHEC').length,
  );
  protected readonly nbRefusesOuEchecsAudit = computed(
    () => this.nbRefusesAudit() + this.nbEchecsAudit(),
  );
  protected readonly nbChiffreesAesAudit = computed(
    () => this.entreesAudit().filter((e) => e.chiffreEnBase).length,
  );
  protected readonly nbAvecDetailsAudit = computed(
    () => this.entreesAudit().filter((e) => Boolean(e.detailsDechiffres)).length,
  );
  protected readonly tousDetailsOuverts = computed(() => {
    const avecDetails = this.entreesAudit().filter((e) => Boolean(e.detailsDechiffres));
    if (avecDetails.length === 0) return false;
    const ouverts = this.detailsOuverts();
    return avecDetails.every((e) => Boolean(ouverts[e.id]));
  });

  ngOnInit(): void {
    this.chargerTout();
  }

  protected changerOnglet(cible: OngletAdmin): void {
    this.erreur.set(null);
    // Retour sur le journal après une gestion des sponsors : on rafraîchit pour voir les nouvelles traces.
    if (cible === 'audit' && this.onglet() === 'sponsors') this.chargerAudit();
    this.onglet.set(cible);
  }

  protected filtresActifs(): boolean {
    return Boolean(
      this.filtreAction || this.filtreResultat || this.filtreRecherche.trim(),
    );
  }

  protected changerFiltreAction(action: string): void {
    this.filtreAction = action;
    this.chargerAudit();
  }

  protected changerFiltreResultat(resultat: string): void {
    this.filtreResultat = resultat;
    this.chargerAudit();
  }

  protected reinitialiserFiltres(): void {
    this.filtreAction = '';
    this.filtreResultat = '';
    this.filtreRecherche = '';
    this.chargerAudit();
  }

  protected chargerTout(): void {
    this.erreur.set(null);
    this.chargementAudit.set(true);
    this.chargementUtilisateurs.set(true);

    forkJoin({
      audit: this.api.journalAudit({ limit: 150 }),
      utilisateurs: this.api.utilisateursAdmin(),
    }).subscribe({
      next: ({ audit, utilisateurs }) => {
        this.entreesAudit.set(audit);
        this.appliquerUtilisateurs(utilisateurs);
        this.chargementAudit.set(false);
        this.chargementUtilisateurs.set(false);
      },
      error: (err: unknown) => {
        this.chargementAudit.set(false);
        this.chargementUtilisateurs.set(false);
        this.erreur.set(messageErreur(err, 'Impossible de charger la console d’administration'));
      },
    });
  }

  protected chargerAudit(): void {
    this.erreur.set(null);
    this.chargementAudit.set(true);
    this.api
      .journalAudit({
        action: this.filtreAction || undefined,
        resultat: this.filtreResultat || undefined,
        q: this.filtreRecherche.trim() || undefined,
        limit: 150,
      })
      .subscribe({
        next: (entrees) => {
          this.entreesAudit.set(entrees);
          this.chargementAudit.set(false);
        },
        error: (err: unknown) => {
          this.chargementAudit.set(false);
          this.erreur.set(messageErreur(err, 'Impossible de charger le journal d’audit'));
        },
      });
  }

  protected chargerUtilisateurs(): void {
    this.erreur.set(null);
    this.chargementUtilisateurs.set(true);
    this.api.utilisateursAdmin().subscribe({
      next: (utilisateurs) => {
        this.appliquerUtilisateurs(utilisateurs);
        this.chargementUtilisateurs.set(false);
      },
      error: (err: unknown) => {
        this.chargementUtilisateurs.set(false);
        this.erreur.set(messageErreur(err, 'Impossible de charger les utilisateurs Keycloak'));
      },
    });
  }

  private appliquerUtilisateurs(liste: UtilisateurAdminVue[]): void {
    this.utilisateurs.set(liste);
    const brouillon: Record<string, string[]> = {};
    for (const u of liste) {
      brouillon[u.id] = [...u.roles];
    }
    this.rolesSelectionnes.set(brouillon);
  }

  protected nomComplet(u: UtilisateurAdminVue): string {
    return [u.prenom, u.nom].filter((s): s is string => Boolean(s?.trim())).join(' ');
  }

  protected idCourt(valeur: string | null): string {
    if (!valeur) return '—';
    return valeur.length > 12 ? `${valeur.slice(0, 8)}…` : valeur;
  }

  protected libelleResultatAudit(resultat: ResultatAudit): string {
    switch (resultat) {
      case 'SUCCES':
        return 'Succès';
      case 'REFUSE':
        return 'Refusé';
      case 'ECHEC':
        return 'Échec';
    }
  }

  protected categorieAction(action: string): string {
    if (
      action === 'CONNEXION' ||
      action === 'CHANGEMENT_ROLE' ||
      action === 'REVOCATION_SESSION'
    ) {
      return 'cat-iam';
    }
    if (action.startsWith('PAIEMENT_')) return 'cat-paiement';
    if (action.startsWith('BILLET_')) return 'cat-billet';
    if (action.startsWith('REMBOURSEMENT_')) return 'cat-remboursement';
    if (action.startsWith('SPONSOR_')) return 'cat-iam';
    return 'cat-evenement';
  }

  protected estDetailOuvert(id: string): boolean {
    return Boolean(this.detailsOuverts()[id]);
  }

  protected basculerDetails(id: string): void {
    this.detailsOuverts.update((actuel) => ({
      ...actuel,
      [id]: !actuel[id],
    }));
  }

  protected basculerTousLesDetails(): void {
    const ouvrir = !this.tousDetailsOuverts();
    const maj: Record<string, boolean> = {};
    if (ouvrir) {
      for (const e of this.entreesAudit()) {
        if (e.detailsDechiffres) {
          maj[e.id] = true;
        }
      }
    }
    this.detailsOuverts.set(maj);
  }

  protected formaterDetails(brut: string): string {
    const texte = brut.trim();
    if (
      (texte.startsWith('{') && texte.endsWith('}')) ||
      (texte.startsWith('[') && texte.endsWith(']'))
    ) {
      try {
        return JSON.stringify(JSON.parse(texte), null, 2);
      } catch {
        return brut;
      }
    }
    return brut;
  }

  protected aRoleSelectionne(userId: string, role: Role): boolean {
    return (this.rolesSelectionnes()[userId] ?? []).includes(role);
  }

  protected basculerRole(userId: string, role: Role): void {
    const actuels = this.rolesSelectionnes()[userId] ?? [];
    const suivants = actuels.includes(role)
      ? actuels.filter((r) => r !== role)
      : [...actuels, role];
    this.rolesSelectionnes.update((carte) => ({
      ...carte,
      [userId]: suivants,
    }));
  }

  protected aModificationsRoles(u: UtilisateurAdminVue): boolean {
    const brouillon = [...(this.rolesSelectionnes()[u.id] ?? [])].sort();
    const originaux = [...u.roles].sort();
    if (brouillon.length !== originaux.length) return true;
    return brouillon.some((r, idx) => r !== originaux[idx]);
  }

  protected activeraMfaObligatoire(u: UtilisateurAdminVue): boolean {
    if (u.mfaConfigure || u.mfaEnAttenteConfiguration) return false;
    const brouillon = this.rolesSelectionnes()[u.id] ?? [];
    return brouillon.includes('ORGANISATEUR') || brouillon.includes('ADMIN');
  }

  protected enregistrerRoles(u: UtilisateurAdminVue): void {
    this.erreur.set(null);
    this.confirmation.set(null);
    this.sauvegardeRolesId.set(u.id);

    const nouveauxRoles = this.rolesSelectionnes()[u.id] ?? [];
    this.api.modifierRolesUtilisateur(u.id, nouveauxRoles).subscribe({
      next: (maj) => {
        this.sauvegardeRolesId.set(null);
        this.utilisateurs.update((liste) =>
          liste.map((item) => (item.id === maj.id ? maj : item)),
        );
        this.rolesSelectionnes.update((carte) => ({
          ...carte,
          [maj.id]: [...maj.roles],
        }));

        const noteMfa =
          maj.mfaEnAttenteConfiguration && !u.mfaEnAttenteConfiguration
            ? ' — MFA TOTP obligatoire activé à la prochaine connexion.'
            : '.';
        this.confirmation.set(
          `Rôles de « ${maj.username} » mis à jour (${maj.roles.join(', ') || 'aucun rôle'})${noteMfa}`,
        );
        this.rafraichirAuditSilencieux();
      },
      error: (err: unknown) => {
        this.sauvegardeRolesId.set(null);
        this.erreur.set(
          messageErreur(err, `Impossible de modifier les rôles de ${u.username}`),
        );
      },
    });
  }

  protected revoquerSessions(u: UtilisateurAdminVue): void {
    this.erreur.set(null);
    this.confirmation.set(null);
    this.revocationSessionsId.set(u.id);

    this.api.revoquerSessionsUtilisateur(u.id).subscribe({
      next: () => {
        this.revocationSessionsId.set(null);
        this.dernierRevoqueId.set(u.id);
        this.confirmation.set(
          `Toutes les sessions actives de « ${u.username} » ont été révoquées dans Keycloak (trace REVOCATION_SESSION enregistrée).`,
        );
        this.rafraichirAuditSilencieux();
      },
      error: (err: unknown) => {
        this.revocationSessionsId.set(null);
        this.erreur.set(
          messageErreur(err, `Impossible de révoquer les sessions de ${u.username}`),
        );
      },
    });
  }

  private rafraichirAuditSilencieux(): void {
    this.api
      .journalAudit({
        action: this.filtreAction || undefined,
        resultat: this.filtreResultat || undefined,
        q: this.filtreRecherche.trim() || undefined,
        limit: 150,
      })
      .subscribe({
        next: (entrees) => this.entreesAudit.set(entrees),
      });
  }
}
