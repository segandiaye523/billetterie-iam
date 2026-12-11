import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { ApiService, messageErreur } from '../../../core/api/api.service';
import {
  BilletOrganisateurVue,
  CategorieStats,
  EvenementOrganisateurVue,
} from '../../../core/api/models';
import { BadgeStatutComponent } from '../../../shared/badge-statut.component';

type FiltreBillet = 'TOUS' | 'VALIDE' | 'UTILISE' | 'REMBOURSE';

@Component({
  selector: 'app-evenement-billets',
  imports: [RouterLink, FormsModule, DatePipe, DecimalPipe, BadgeStatutComponent],
  template: `
    <p class="retour"><a routerLink="/organisateur">← Retour au tableau de bord organisateur</a></p>

    @if (erreur()) {
      <section class="carte erreur">{{ erreur() }}</section>
    }
    @if (confirmation()) {
      <section class="carte confirmation">✅ {{ confirmation() }}</section>
    }

    @if (chargement()) {
      <section class="carte">Chargement des billets et statistiques de l’événement…</section>
    } @else {
      @if (evenement(); as ev) {
        <section class="carte entete-ev">
          <div>
            <div class="titre-ligne">
              <h1>{{ ev.titre }}</h1>
              <app-badge-statut [statut]="ev.statut" />
            </div>
            <p class="meta">
              📅 {{ ev.dateDebut | date: 'dd/MM/yyyy à HH:mm' }} · 📍 {{ ev.lieu }}
            </p>
            <p class="resume-chiffres">
              <strong>{{ ev.vendues | number }}</strong> / {{ ev.capaciteTotale | number }} places vendues
              ({{ tauxGlobal(ev) }} %) · Recette nette :
              <strong>{{ ev.recette | number }} FCFA</strong>
            </p>
          </div>

          <div class="actions-entete">
            <button
              type="button"
              [disabled]="exportEnCours()"
              (click)="exporterCsv(ev)"
            >
              {{ exportEnCours() ? '⏳ Génération CSV…' : '⬇ Exporter en CSV' }}
            </button>
            @if (ev.statut === 'PUBLIE') {
              <a class="btn secondaire" [routerLink]="['/evenements', ev.id]">Voir le plan</a>
            }
          </div>
        </section>

        <!-- Statistiques par catégorie -->
        <section class="carte">
          <h2>📊 Remplissage par catégorie</h2>
          <div class="grille-categories">
            @for (cat of ev.categories; track cat.id) {
              <div class="carte-cat">
                <div class="cat-haut">
                  <strong>{{ cat.nom }}</strong>
                  <span class="cat-prix">{{ cat.prix | number }} FCFA</span>
                </div>
                <div class="jauge-piste">
                  <div class="jauge-remplie" [style.width.%]="tauxCategorie(cat)"></div>
                </div>
                <div class="cat-chiffres">
                  <span><strong>{{ cat.vendues }}</strong> / {{ cat.capacite }} vendues ({{ tauxCategorie(cat) }} %)</span>
                  <span>{{ cat.libres }} libres · {{ cat.bloquees }} bloquées</span>
                </div>
                <div class="cat-recette">
                  CA catégorie : <strong>{{ cat.vendues * cat.prix | number }} FCFA</strong>
                </div>
              </div>
            }
          </div>
        </section>

        <!-- Liste et filtres des billets -->
        <section class="carte">
          <div class="barre-filtres">
            <h2>🎟️ Billets émis ({{ billetsFiltres().length }})</h2>
            <div class="filtres" role="group" aria-label="Filtrer par statut">
              <button
                type="button"
                class="filtre"
                [class.actif]="filtre() === 'TOUS'"
                (click)="filtre.set('TOUS')"
              >
                Tous ({{ billets().length }})
              </button>
              <button
                type="button"
                class="filtre"
                [class.actif]="filtre() === 'VALIDE'"
                (click)="filtre.set('VALIDE')"
              >
                Valides ({{ nbParStatut('VALIDE') }})
              </button>
              <button
                type="button"
                class="filtre"
                [class.actif]="filtre() === 'UTILISE'"
                (click)="filtre.set('UTILISE')"
              >
                Scannés ({{ nbParStatut('UTILISE') }})
              </button>
              <button
                type="button"
                class="filtre"
                [class.actif]="filtre() === 'REMBOURSE'"
                (click)="filtre.set('REMBOURSE')"
              >
                Remboursés ({{ nbParStatut('REMBOURSE') }})
              </button>
            </div>
          </div>

          @if (reservationEnRemboursementId(); as resIdCible) {
            <div class="encart-remboursement">
              <h3>💸 Rembourser immédiatement la réservation <code>{{ court(resIdCible) }}</code></h3>
              <p>
                Cette action annule tous les billets liés à cette réservation et remet immédiatement
                les places correspondantes en vente libre (F11).
              </p>
              <form (ngSubmit)="confirmerRemboursementDirect()" class="form-remb">
                <input
                  type="text"
                  name="motifOrganisateur"
                  required
                  maxlength="500"
                  [(ngModel)]="motifRemboursement"
                  placeholder="Motif du remboursement…"
                />
                <div class="boutons-remb">
                  <button
                    type="submit"
                    [disabled]="remboursementEnCours() || !motifRemboursement.trim()"
                  >
                    {{ remboursementEnCours() ? '⏳ Remboursement…' : '✅ Confirmer le remboursement' }}
                  </button>
                  <button
                    type="button"
                    class="secondaire"
                    [disabled]="remboursementEnCours()"
                    (click)="annulerSaisieRemboursement()"
                  >
                    Annuler
                  </button>
                </div>
              </form>
            </div>
          }

          @if (billetsFiltres().length === 0) {
            <p class="vide">Aucun billet ne correspond au filtre sélectionné.</p>
          } @else {
            <div class="table-scroll">
              <table class="table-billets">
                <thead>
                  <tr>
                    <th>Place</th>
                    <th>Catégorie</th>
                    <th>Tarif</th>
                    <th>Statut</th>
                    <th>JTI / Réservation</th>
                    <th>Émission & Scan</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  @for (b of billetsFiltres(); track b.id) {
                    <tr>
                      <td>
                        <span class="place-badge">{{ b.rang }}{{ b.numero }}</span>
                      </td>
                      <td>{{ b.categorie }}</td>
                      <td><strong>{{ b.prix | number }} FCFA</strong></td>
                      <td><app-badge-statut [statut]="b.statut" /></td>
                      <td>
                        <div class="codes-cell">
                          <span [title]="b.jti">JTI : <code>{{ court(b.jti) }}</code></span>
                          <span class="res-ref" [title]="b.reservationId">
                            Rés. <code>{{ court(b.reservationId) }}</code>
                          </span>
                        </div>
                      </td>
                      <td class="dates-cell">
                        <div>Émis : {{ b.createdAt | date: 'dd/MM/yyyy HH:mm' }}</div>
                        @if (b.dateScan) {
                          <div class="scan-info">Scanné : {{ b.dateScan | date: 'dd/MM/yyyy HH:mm:ss' }}</div>
                        }
                      </td>
                      <td>
                        @if (b.statut === 'VALIDE') {
                          <button
                            type="button"
                            class="secondaire danger btn-petit"
                            [disabled]="remboursementEnCours()"
                            (click)="ouvrirRemboursementDirect(b)"
                          >
                            Rembourser cette réservation
                          </button>
                        } @else {
                          <span class="tiret">—</span>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </section>
      }
    }
  `,
  styles: `
    .retour { margin: 0 0 12px; font-size: 14px; }
    .confirmation {
      background: #f0fdf4;
      border-color: #86efac;
      color: #166534;
      font-weight: 600;
    }

    .entete-ev {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      flex-wrap: wrap;
    }
    .titre-ligne { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 6px; }
    h1 { margin: 0; font-size: 1.4rem; }
    h2 { margin: 0 0 14px; font-size: 1.12rem; }
    .meta { margin: 0 0 8px; color: #52606d; font-size: 14px; }
    .resume-chiffres { margin: 0; font-size: 14px; color: #1f2933; }
    .actions-entete { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
    a.btn { text-decoration: none; display: inline-flex; align-items: center; }
    a.btn.secondaire { background: #fff; color: var(--vert); border: 1px solid var(--vert); }

    .grille-categories {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
      gap: 12px;
    }
    .carte-cat {
      border: 1px solid var(--bord);
      border-radius: 8px;
      padding: 14px;
      background: #f8fafc;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .cat-haut { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    .cat-prix { font-size: 13px; font-weight: 600; color: #334155; }
    .jauge-piste { height: 8px; background: #e2e8f0; border-radius: 999px; overflow: hidden; }
    .jauge-remplie { height: 100%; background: var(--vert); border-radius: 999px; }
    .cat-chiffres { display: flex; flex-direction: column; gap: 2px; font-size: 12px; color: #52606d; }
    .cat-recette { font-size: 13px; color: #0f172a; padding-top: 6px; border-top: 1px solid #e2e8f0; }

    .barre-filtres {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
      margin-bottom: 16px;
    }
    .barre-filtres h2 { margin: 0; }
    .filtres { display: flex; gap: 6px; flex-wrap: wrap; }
    .filtre {
      background: #f1f5f9;
      color: #334155;
      border: 1px solid #cbd5e1;
      padding: 6px 12px;
      font-size: 13px;
      font-weight: 600;
      border-radius: 999px;
    }
    .filtre.actif {
      background: var(--vert);
      color: #fff;
      border-color: var(--vert);
    }

    .encart-remboursement {
      background: #fffbeb;
      border: 1px solid #f59e0b;
      border-left: 4px solid #d97706;
      border-radius: 8px;
      padding: 14px 16px;
      margin-bottom: 16px;
    }
    .encart-remboursement h3 { margin: 0 0 6px; font-size: 1rem; color: #78350f; }
    .encart-remboursement p { margin: 0 0 10px; font-size: 13px; color: #92400e; }
    .form-remb { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
    .form-remb input {
      flex: 1 1 280px;
      padding: 8px 12px;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      font-size: 14px;
      font-family: inherit;
    }
    .boutons-remb { display: flex; gap: 8px; flex-wrap: wrap; }

    .vide { margin: 0; color: #52606d; font-size: 14px; }

    .table-scroll { overflow-x: auto; }
    .table-billets {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
    }
    .table-billets th,
    .table-billets td {
      text-align: left;
      padding: 10px 10px;
      border-bottom: 1px solid #e2e8f0;
      vertical-align: middle;
    }
    .table-billets th {
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      color: #475569;
      background: #f8fafc;
    }
    .place-badge {
      background: #0f172a;
      color: #fff;
      padding: 3px 9px;
      border-radius: 999px;
      font-weight: 700;
      font-size: 12px;
    }
    .codes-cell { display: flex; flex-direction: column; gap: 3px; font-size: 12px; }
    .codes-cell code {
      background: #f1f5f9;
      padding: 1px 5px;
      border-radius: 4px;
      color: #0f172a;
    }
    .res-ref { color: #64748b; }
    .dates-cell { font-size: 12px; color: #475569; }
    .scan-info { color: #075985; font-weight: 600; margin-top: 2px; }

    .btn-petit { padding: 5px 10px; font-size: 12px; white-space: nowrap; }
    button.danger { color: var(--rouge); border-color: var(--rouge); }
    .tiret { color: #94a3b8; }
  `,
})
export class EvenementBilletsComponent implements OnInit {
  /** Paramètre de route /organisateur/evenements/:id/billets */
  readonly id = input<string | undefined>(undefined);

  private readonly api = inject(ApiService);

  protected readonly evenement = signal<EvenementOrganisateurVue | null>(null);
  protected readonly billets = signal<BilletOrganisateurVue[]>([]);
  protected readonly filtre = signal<FiltreBillet>('TOUS');
  protected readonly chargement = signal(true);
  protected readonly erreur = signal<string | null>(null);
  protected readonly confirmation = signal<string | null>(null);
  protected readonly exportEnCours = signal(false);

  protected readonly reservationEnRemboursementId = signal<string | null>(null);
  protected readonly remboursementEnCours = signal(false);
  protected motifRemboursement = 'Remboursement accordé par l’organisateur';

  protected readonly billetsFiltres = computed(() => {
    const f = this.filtre();
    const tous = this.billets();
    return f === 'TOUS' ? tous : tous.filter((b) => b.statut === f);
  });

  ngOnInit(): void {
    this.charger();
  }

  protected charger(): void {
    const evtId = this.id();
    if (!evtId) {
      this.erreur.set('Identifiant d’événement manquant.');
      this.chargement.set(false);
      return;
    }
    this.erreur.set(null);
    forkJoin({
      evenement: this.api.monEvenement(evtId),
      billets: this.api.billetsEvenement(evtId),
    }).subscribe({
      next: ({ evenement, billets }) => {
        this.evenement.set(evenement);
        this.billets.set(billets);
        this.chargement.set(false);
      },
      error: (err: unknown) => {
        this.erreur.set(messageErreur(err, 'Impossible de charger les billets de cet événement'));
        this.chargement.set(false);
      },
    });
  }

  protected nbParStatut(statut: 'VALIDE' | 'UTILISE' | 'REMBOURSE'): number {
    return this.billets().filter((b) => b.statut === statut).length;
  }

  protected tauxGlobal(ev: EvenementOrganisateurVue): number {
    if (ev.capaciteTotale <= 0) return 0;
    return Math.min(100, Math.round((ev.vendues / ev.capaciteTotale) * 100));
  }

  protected tauxCategorie(cat: CategorieStats): number {
    if (cat.capacite <= 0) return 0;
    return Math.min(100, Math.round((cat.vendues / cat.capacite) * 100));
  }

  protected court(valeur: string): string {
    return valeur.length > 8 ? `${valeur.slice(0, 8)}…` : valeur;
  }

  protected exporterCsv(ev: EvenementOrganisateurVue): void {
    this.erreur.set(null);
    this.exportEnCours.set(true);
    this.api.exporterBilletsCsv(ev.id).subscribe({
      next: (blob) => {
        this.exportEnCours.set(false);
        const slug = ev.titre
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
        const url = URL.createObjectURL(blob);
        const lien = document.createElement('a');
        lien.href = url;
        lien.download = `billets-${slug || ev.id}.csv`;
        document.body.appendChild(lien);
        lien.click();
        document.body.removeChild(lien);
        URL.revokeObjectURL(url);
      },
      error: (err: unknown) => {
        this.exportEnCours.set(false);
        this.erreur.set(messageErreur(err, 'Impossible d’exporter le fichier CSV'));
      },
    });
  }

  protected ouvrirRemboursementDirect(billet: BilletOrganisateurVue): void {
    this.erreur.set(null);
    this.confirmation.set(null);
    this.motifRemboursement = 'Remboursement accordé par l’organisateur';
    this.reservationEnRemboursementId.set(billet.reservationId);
  }

  protected annulerSaisieRemboursement(): void {
    this.reservationEnRemboursementId.set(null);
  }

  protected confirmerRemboursementDirect(): void {
    const reservationId = this.reservationEnRemboursementId();
    const motif = this.motifRemboursement.trim();
    if (!reservationId || !motif || this.remboursementEnCours()) return;

    this.remboursementEnCours.set(true);
    this.erreur.set(null);
    this.api.demanderRemboursement(reservationId, motif).subscribe({
      next: (demande) => {
        this.remboursementEnCours.set(false);
        this.reservationEnRemboursementId.set(null);
        this.confirmation.set(
          `Réservation remboursée (${demande.placesResume} — ${demande.montant.toLocaleString('fr-FR')} FCFA). Les places sont à nouveau libres.`,
        );
        this.charger();
      },
      error: (err: unknown) => {
        this.remboursementEnCours.set(false);
        this.erreur.set(messageErreur(err, 'Échec du remboursement de cette réservation'));
      },
    });
  }
}
