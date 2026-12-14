import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { ApiService, messageErreur } from '../../../core/api/api.service';
import {
  DemandeRemboursementVue,
  EvenementOrganisateurVue,
  metaTypeEvenement,
  visuelEvenement,
} from '../../../core/api/models';
import { BadgeStatutComponent } from '../../../shared/badge-statut.component';

type OngletOrganisateur = 'evenements' | 'remboursements';

@Component({
  selector: 'app-organisateur-dashboard',
  imports: [RouterLink, FormsModule, DatePipe, DecimalPipe, BadgeStatutComponent],
  template: `
    <section class="carte entete">
      <div>
        <h1>Espace organisateur</h1>
        <p>Pilotez vos événements, suivez les ventes en direct, exportez les billets et gérez les remboursements.</p>
      </div>
      <a class="btn" routerLink="/organisateur/nouveau">+ Nouvel événement</a>
    </section>

    @if (!chargement()) {
      <section class="grille-kpi" aria-label="Résumé global organisateur">
        <div class="carte kpi">
          <span class="kpi-label">Événements</span>
          <strong class="kpi-valeur">{{ evenements().length }}</strong>
        </div>
        <div class="carte kpi">
          <span class="kpi-label">Billets vendus</span>
          <strong class="kpi-valeur">
            {{ totalVendus() | number }}
            <small>/ {{ totalCapacite() | number }}</small>
          </strong>
        </div>
        <div class="carte kpi">
          <span class="kpi-label">Remplissage moyen</span>
          <strong class="kpi-valeur">{{ tauxRemplissageMoyen() }} %</strong>
        </div>
        <div class="carte kpi kpi-accent">
          <span class="kpi-label">Chiffre d’affaires</span>
          <strong class="kpi-valeur">{{ recetteTotale() | number }} FCFA</strong>
        </div>
        <button
          type="button"
          class="carte kpi kpi-bouton"
          [class.kpi-alerte]="nbRemboursementsEnAttente() > 0"
          (click)="onglet.set('remboursements')"
        >
          <span class="kpi-label">Remboursements en attente</span>
          <strong class="kpi-valeur">
            {{ nbRemboursementsEnAttente() }}
            @if (nbRemboursementsEnAttente() > 0) {
              <span class="pastille-alerte">À traiter</span>
            }
          </strong>
        </button>
      </section>
    }

    <nav class="onglets" aria-label="Sections organisateur">
      <button
        type="button"
        class="onglet"
        [class.actif]="onglet() === 'evenements'"
        (click)="onglet.set('evenements')"
      >
        📅 Mes événements ({{ evenements().length }})
      </button>
      <button
        type="button"
        class="onglet"
        [class.actif]="onglet() === 'remboursements'"
        (click)="onglet.set('remboursements')"
      >
        💸 Demandes de remboursement ({{ remboursements().length }})
        @if (nbRemboursementsEnAttente() > 0) {
          <span class="compteur-attente">{{ nbRemboursementsEnAttente() }}</span>
        }
      </button>
    </nav>

    @if (erreur()) {
      <section class="carte erreur">{{ erreur() }}</section>
    }
    @if (confirmation()) {
      <section class="carte confirmation">✅ {{ confirmation() }}</section>
    }

    @if (chargement()) {
      <section class="carte">Chargement de votre tableau de bord…</section>
    } @else if (onglet() === 'evenements') {
      @if (evenements().length === 0) {
        <section class="carte">
          <p>Vous n’avez encore créé aucun événement.</p>
          <a class="btn" routerLink="/organisateur/nouveau">Créer mon premier événement</a>
        </section>
      } @else {
        @for (ev of evenements(); track ev.id) {
          <article class="carte carte-orga">
            <div class="ligne-haut">
              <div class="bloc-titre-orga">
                <img class="mini-affiche" [src]="visuel(ev)" [alt]="ev.titre" />
                <div>
                  <span class="tag-type-orga">
                    {{ metaType(ev).icone }} {{ metaType(ev).libelle }}
                  </span>
                  <h2>{{ ev.titre }}</h2>
                  <p class="meta">
                    {{ ev.dateDebut | date: 'dd/MM/yyyy HH:mm' }} · 📍 {{ ev.lieu }} ·
                    <app-badge-statut [statut]="ev.statut" />
                  </p>
                </div>
              </div>
              <div class="actions">
                <a
                  class="btn"
                  [routerLink]="['/organisateur/evenements', ev.id, 'billets']"
                >
                  📋 Billets & Remboursements
                </a>
                <button
                  type="button"
                  class="secondaire"
                  [disabled]="exportEnCoursId() === ev.id"
                  (click)="exporterCsv(ev)"
                >
                  {{ exportEnCoursId() === ev.id ? '⏳ Export…' : '⬇ Export CSV' }}
                </button>
                @if (ev.statut === 'BROUILLON') {
                  <button type="button" (click)="publier(ev.id)">Publier</button>
                  <button type="button" class="secondaire danger" (click)="supprimer(ev.id)">
                    Supprimer
                  </button>
                }
                @if (ev.statut !== 'ANNULE') {
                  <a class="btn secondaire" [routerLink]="['/organisateur/editer', ev.id]">
                    Modifier
                  </a>
                }
                @if (ev.statut === 'PUBLIE') {
                  <a class="btn secondaire" [routerLink]="['/evenements', ev.id]">Voir le plan</a>
                  <button type="button" class="secondaire danger" (click)="annuler(ev.id)">
                    Annuler
                  </button>
                }
              </div>
            </div>

            <div class="bloc-jauge">
              <div class="jauge-entete">
                <span>Taux de remplissage</span>
                <strong>
                  {{ tauxEvenement(ev) }} % ({{ ev.vendues | number }} / {{ ev.capaciteTotale | number }} places vendues)
                </strong>
              </div>
              <div class="jauge-piste" role="progressbar" [attr.aria-valuenow]="tauxEvenement(ev)" aria-valuemin="0" aria-valuemax="100">
                <div class="jauge-remplie" [style.width.%]="tauxEvenement(ev)"></div>
              </div>
            </div>

            <div class="indicateurs">
              <div><span>Capacité</span><strong>{{ ev.capaciteTotale | number }}</strong></div>
              <div><span>Libres</span><strong>{{ ev.libres | number }}</strong></div>
              <div><span>Bloquées (10 min)</span><strong>{{ ev.bloquees | number }}</strong></div>
              <div><span>Vendues</span><strong>{{ ev.vendues | number }}</strong></div>
              <div><span>Recette</span><strong>{{ ev.recette | number }} FCFA</strong></div>
            </div>
          </article>
        }
      }
    } @else {
      @if (remboursements().length === 0) {
        <section class="carte">
          <p>Aucune demande de remboursement reçue pour vos événements.</p>
        </section>
      } @else {
        <div class="liste-remboursements">
          @for (d of remboursements(); track d.id) {
            <article class="carte carte-demande" [class.en-attente]="d.statut === 'EN_ATTENTE'">
              <div class="demande-entete">
                <div>
                  <h3>{{ d.evenementTitre }}</h3>
                  <p class="meta">
                    Demandé le {{ d.createdAt | date: 'dd/MM/yyyy à HH:mm' }} ·
                    {{ d.nbPlaces }} place(s) (<strong>{{ d.placesResume }}</strong>) ·
                    Montant : <strong>{{ d.montant | number }} FCFA</strong>
                  </p>
                </div>
                <app-badge-statut
                  [statut]="d.statut"
                  [texte]="d.statut === 'EN_ATTENTE' ? 'En attente' : undefined"
                />
              </div>

              <div class="motif-client">
                <span class="motif-lbl">Motif :</span>
                <span>{{ d.motif }}</span>
              </div>

              @if (d.statut === 'EN_ATTENTE') {
                <div class="zone-decision">
                  <input
                    type="text"
                    [name]="'commentaire-' + d.id"
                    maxlength="500"
                    placeholder="Réponse / commentaire optionnel pour le client…"
                    [ngModel]="commentairePour(d.id)"
                    (ngModelChange)="definirCommentaire(d.id, $event)"
                    [disabled]="traitementDemandeId() === d.id"
                  />
                  <div class="boutons-decision">
                    <button
                      type="button"
                      [disabled]="traitementDemandeId() === d.id"
                      (click)="approuverDemande(d)"
                    >
                      ✅ Approuver & libérer les places
                    </button>
                    <button
                      type="button"
                      class="secondaire danger"
                      [disabled]="traitementDemandeId() === d.id"
                      (click)="refuserDemande(d)"
                    >
                      ✕ Refuser
                    </button>
                  </div>
                </div>
              } @else {
                <p class="meta-traitement">
                  Traitée le {{ d.processedAt | date: 'dd/MM/yyyy à HH:mm' }}
                  @if (d.commentaireOrganisateur) {
                    <span> — Note : « {{ d.commentaireOrganisateur }} »</span>
                  }
                </p>
              }
            </article>
          }
        </div>
      }
    }
  `,
  styles: `
    .entete { display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; }
    .entete h1 { margin: 0 0 6px; }
    .entete p { margin: 0; color: #52606d; }

    .grille-kpi {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 12px;
      margin-bottom: 16px;
    }
    .kpi {
      margin-bottom: 0;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      text-align: left;
    }
    .kpi-bouton {
      background: #fff;
      color: var(--texte);
      border: 1px solid var(--bord);
      cursor: pointer;
    }
    .kpi-bouton:hover { border-color: var(--vert); }
    .kpi-accent { border-left: 4px solid var(--vert); }
    .kpi-alerte {
      border-left: 4px solid #d97706;
      background: #fffbeb;
    }
    .kpi-label { font-size: 12px; color: #52606d; font-weight: 600; text-transform: uppercase; letter-spacing: 0.03em; }
    .kpi-valeur { font-size: 1.35rem; color: var(--texte); display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .kpi-valeur small { font-size: 0.85rem; color: #64748b; font-weight: 500; }
    .pastille-alerte {
      background: #fef3c7;
      color: #92400e;
      border: 1px solid #f59e0b;
      font-size: 11px;
      padding: 2px 8px;
      border-radius: 999px;
      font-weight: 700;
    }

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
    .compteur-attente {
      background: #d97706;
      color: #fff;
      font-size: 12px;
      padding: 1px 8px;
      border-radius: 999px;
      font-weight: 700;
    }

    .confirmation {
      background: #f0fdf4;
      border-color: #86efac;
      color: #166534;
      font-weight: 600;
    }

    .ligne-haut { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
    .bloc-titre-orga { display: flex; align-items: center; gap: 14px; }
    .mini-affiche {
      width: 84px;
      height: 62px;
      border-radius: 10px;
      object-fit: cover;
      border: 1px solid var(--bord);
      flex-shrink: 0;
    }
    .tag-type-orga {
      display: inline-block;
      font-size: 11.5px;
      font-weight: 700;
      color: var(--vert-fonce);
      background: var(--vert-clair);
      padding: 2px 8px;
      border-radius: 999px;
      margin-bottom: 4px;
    }
    h2 { margin: 0 0 6px; font-size: 1.15rem; }
    h3 { margin: 0 0 4px; font-size: 1.08rem; }
    .meta { margin: 0; font-size: 13px; color: #52606d; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }

    .bloc-jauge { margin-top: 14px; }
    .jauge-entete {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12px;
      color: #52606d;
      margin-bottom: 6px;
      gap: 8px;
      flex-wrap: wrap;
    }
    .jauge-entete strong { color: var(--texte); }
    .jauge-piste {
      height: 10px;
      background: #e2e8f0;
      border-radius: 999px;
      overflow: hidden;
    }
    .jauge-remplie {
      height: 100%;
      background: linear-gradient(90deg, #00853f, #16a34a);
      border-radius: 999px;
      transition: width 0.25s ease;
    }

    .indicateurs {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
      gap: 10px; margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--bord);
    }
    .indicateurs div { display: flex; flex-direction: column; font-size: 12px; color: #52606d; }
    .indicateurs strong { font-size: 15px; color: var(--texte); margin-top: 2px; }

    .liste-remboursements { display: flex; flex-direction: column; gap: 12px; }
    .carte-demande { margin-bottom: 0; }
    .carte-demande.en-attente { border-left: 4px solid #d97706; }
    .demande-entete {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      flex-wrap: wrap;
      margin-bottom: 10px;
    }
    .motif-client {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      padding: 10px 12px;
      font-size: 14px;
      margin-bottom: 12px;
    }
    .motif-lbl { font-weight: 700; color: #334155; margin-right: 6px; }

    .zone-decision {
      display: flex;
      gap: 10px;
      flex-wrap: wrap;
      align-items: center;
    }
    .zone-decision input {
      flex: 1 1 260px;
      padding: 8px 12px;
      border: 1px solid var(--bord);
      border-radius: 6px;
      font-size: 14px;
      font-family: inherit;
    }
    .boutons-decision { display: flex; gap: 8px; flex-wrap: wrap; }
    .meta-traitement { margin: 0; font-size: 13px; color: #475569; }

    button.danger { color: var(--rouge); border-color: var(--rouge); }
    a.btn { text-decoration: none; display: inline-flex; align-items: center; }
    a.btn.secondaire { background: #fff; color: var(--vert); border: 1px solid var(--vert); }
  `,
})
export class OrganisateurDashboardComponent implements OnInit {
  private readonly api = inject(ApiService);

  protected readonly onglet = signal<OngletOrganisateur>('evenements');
  protected readonly evenements = signal<EvenementOrganisateurVue[]>([]);
  protected readonly remboursements = signal<DemandeRemboursementVue[]>([]);
  protected readonly chargement = signal(true);
  protected readonly erreur = signal<string | null>(null);
  protected readonly confirmation = signal<string | null>(null);
  protected readonly exportEnCoursId = signal<string | null>(null);
  protected readonly traitementDemandeId = signal<string | null>(null);

  private readonly commentaires = new Map<string, string>();

  protected commentairePour(id: string): string {
    return this.commentaires.get(id) ?? '';
  }

  protected definirCommentaire(id: string, valeur: string): void {
    this.commentaires.set(id, valeur);
  }

  protected readonly totalCapacite = computed(() =>
    this.evenements().reduce((acc, ev) => acc + ev.capaciteTotale, 0),
  );
  protected readonly totalVendus = computed(() =>
    this.evenements().reduce((acc, ev) => acc + ev.vendues, 0),
  );
  protected readonly recetteTotale = computed(() =>
    this.evenements().reduce((acc, ev) => acc + ev.recette, 0),
  );
  protected readonly tauxRemplissageMoyen = computed(() => {
    const cap = this.totalCapacite();
    return cap > 0 ? Math.round((this.totalVendus() / cap) * 100) : 0;
  });
  protected readonly nbRemboursementsEnAttente = computed(
    () => this.remboursements().filter((d) => d.statut === 'EN_ATTENTE').length,
  );

  ngOnInit(): void {
    this.charger();
  }

  protected charger(): void {
    forkJoin({
      evenements: this.api.mesEvenements(),
      remboursements: this.api.remboursementsOrganisateur(),
    }).subscribe({
      next: ({ evenements, remboursements }) => {
        this.evenements.set(evenements);
        this.remboursements.set(remboursements);
        this.chargement.set(false);
      },
      error: (err: unknown) => {
        this.erreur.set(messageErreur(err, 'Impossible de charger votre espace organisateur'));
        this.chargement.set(false);
      },
    });
  }

  protected tauxEvenement(ev: EvenementOrganisateurVue): number {
    if (ev.capaciteTotale <= 0) return 0;
    return Math.min(100, Math.round((ev.vendues / ev.capaciteTotale) * 100));
  }

  protected metaType(ev: EvenementOrganisateurVue) {
    return metaTypeEvenement(ev.typeEvenement);
  }

  protected visuel(ev: EvenementOrganisateurVue): string {
    return visuelEvenement(ev.imageUrl, ev.typeEvenement);
  }

  protected exporterCsv(ev: EvenementOrganisateurVue): void {
    this.erreur.set(null);
    this.exportEnCoursId.set(ev.id);
    this.api.exporterBilletsCsv(ev.id).subscribe({
      next: (blob) => {
        this.exportEnCoursId.set(null);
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
        this.exportEnCoursId.set(null);
        this.erreur.set(messageErreur(err, 'Impossible d’exporter les billets en CSV'));
      },
    });
  }

  protected approuverDemande(d: DemandeRemboursementVue): void {
    this.erreur.set(null);
    this.confirmation.set(null);
    this.traitementDemandeId.set(d.id);
    this.api.approuverRemboursement(d.id, this.commentaires.get(d.id)).subscribe({
      next: (maj) => {
        this.traitementDemandeId.set(null);
        this.confirmation.set(
          `Remboursement approuvé (${maj.placesResume}) : les places ont été remises en vente.`,
        );
        this.charger();
      },
      error: (err: unknown) => {
        this.traitementDemandeId.set(null);
        this.erreur.set(messageErreur(err, 'Impossible d’approuver cette demande'));
      },
    });
  }

  protected refuserDemande(d: DemandeRemboursementVue): void {
    this.erreur.set(null);
    this.confirmation.set(null);
    this.traitementDemandeId.set(d.id);
    this.api.refuserRemboursement(d.id, this.commentaires.get(d.id)).subscribe({
      next: (maj) => {
        this.traitementDemandeId.set(null);
        this.confirmation.set(`Demande de remboursement (${maj.placesResume}) refusée.`);
        this.charger();
      },
      error: (err: unknown) => {
        this.traitementDemandeId.set(null);
        this.erreur.set(messageErreur(err, 'Impossible de refuser cette demande'));
      },
    });
  }

  protected publier(id: string): void {
    this.erreur.set(null);
    this.api.publierEvenement(id).subscribe({
      next: () => this.charger(),
      error: (err: unknown) => this.erreur.set(messageErreur(err)),
    });
  }

  protected annuler(id: string): void {
    this.erreur.set(null);
    this.api.annulerEvenement(id).subscribe({
      next: () => this.charger(),
      error: (err: unknown) => this.erreur.set(messageErreur(err)),
    });
  }

  protected supprimer(id: string): void {
    this.erreur.set(null);
    this.api.supprimerEvenement(id).subscribe({
      next: () => this.charger(),
      error: (err: unknown) => this.erreur.set(messageErreur(err)),
    });
  }
}
