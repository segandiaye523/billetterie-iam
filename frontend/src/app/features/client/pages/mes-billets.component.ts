import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { ApiService, messageErreur } from '../../../core/api/api.service';
import {
  BilletVue,
  DemandeRemboursementVue,
  ReservationVue,
  metaTypeEvenement,
  visuelEvenement,
} from '../../../core/api/models';
import { BadgeStatutComponent } from '../../../shared/badge-statut.component';
import { CompteAReboursComponent } from '../../../shared/compte-a-rebours.component';

type OngletClient = 'billets' | 'reservations' | 'remboursements';

@Component({
  selector: 'app-mes-billets',
  imports: [
    RouterLink,
    FormsModule,
    DatePipe,
    DecimalPipe,
    BadgeStatutComponent,
    CompteAReboursComponent,
  ],
  template: `
    <section class="carte entete-client">
      <div>
        <h1>Mes billets & réservations</h1>
        <p class="sous-titre">
          Retrouvez vos billets QR nominatifs signés, vos réservations et le suivi de vos remboursements.
        </p>
      </div>
      <a class="lien-mailpit" href="/mail/" target="_blank" rel="noopener">
        📬 Ouvrir la boîte e-mail de démo (Mailpit)
      </a>
    </section>

    <nav class="onglets" aria-label="Navigation espace client">
      <button
        type="button"
        class="onglet"
        [class.actif]="onglet() === 'billets'"
        (click)="onglet.set('billets')"
      >
        🎟️ Mes billets ({{ billets().length }})
      </button>
      <button
        type="button"
        class="onglet"
        [class.actif]="onglet() === 'reservations'"
        (click)="onglet.set('reservations')"
      >
        🕒 Mes réservations ({{ reservations().length }})
      </button>
      <button
        type="button"
        class="onglet"
        [class.actif]="onglet() === 'remboursements'"
        (click)="onglet.set('remboursements')"
      >
        💸 Remboursements ({{ remboursements().length }})
      </button>
    </nav>

    @if (erreur()) {
      <section class="carte erreur">{{ erreur() }}</section>
    }
    @if (confirmation()) {
      <section class="carte confirmation">✅ {{ confirmation() }}</section>
    }

    @if (chargement()) {
      <section class="carte">Chargement de votre espace client…</section>
    } @else if (onglet() === 'billets') {
      @if (billets().length === 0) {
        <section class="carte vide">
          <p>Vous n’avez encore aucun billet émis.</p>
          @if (reservationsEnAttente() > 0) {
            <p class="alerte-attente">
              ⏳ Vous avez <strong>{{ reservationsEnAttente() }}</strong> réservation(s) en attente
              de paiement.
            </p>
          }
          <div class="actions-vide">
            @if (reservationsEnAttente() > 0) {
              <button type="button" (click)="onglet.set('reservations')">
                Finaliser mon paiement
              </button>
            }
            <a class="btn" [class.secondaire]="reservationsEnAttente() > 0" routerLink="/">
              Parcourir les événements
            </a>
          </div>
        </section>
      } @else {
        <div class="liste-billets">
          @for (b of billets(); track b.id) {
            <article class="carte carte-billet" [class.billet-inactif]="b.statut !== 'VALIDE'">
              <div class="billet-photo">
                <img [src]="visuelBillet(b)" [alt]="b.evenementTitre" />
                <div class="billet-photo-voile">
                  <app-badge-statut [statut]="b.statut" />
                  <div class="billet-photo-bas">
                    <span class="photo-cat">
                      {{ metaType(b).icone }} {{ b.categorie }}
                    </span>
                    <strong class="photo-siege">Place {{ b.rang }}{{ b.numero }}</strong>
                  </div>
                </div>
              </div>

              <div class="billet-infos">
                <div>
                  <div class="billet-badges">
                    <span class="categorie-tag">
                      {{ metaType(b).icone }} {{ metaType(b).libelle }}
                    </span>
                    <span class="categorie-tag">{{ b.categorie }}</span>
                    <span class="place-tag">Place {{ b.rang }}{{ b.numero }}</span>
                  </div>

                  <h2>{{ b.evenementTitre }}</h2>

                  <p class="billet-meta">
                    <span>📅 {{ b.evenementDate | date: 'dd/MM/yyyy à HH:mm' }}</span>
                    <span>📍 {{ b.evenementLieu }}</span>
                  </p>

                  <p class="billet-prix">
                    Tarif : <strong>{{ b.prix | number }} FCFA</strong>
                  </p>

                  <div class="billet-jti">
                    <span class="jti-label">JTI :</span>
                    <code [title]="b.jti">{{ jtiCourt(b.jti) }}</code>
                    <span class="jti-complet">({{ b.jti }})</span>
                  </div>

                  @if (b.dateScan) {
                    <p class="date-scan">
                      Scanné au contrôle le {{ b.dateScan | date: 'dd/MM/yyyy à HH:mm' }}
                    </p>
                  }
                </div>

                <div>
                  <div class="billet-actions">
                    <a
                      class="btn"
                      [href]="b.qrCodeDataUrl"
                      [download]="'billet-' + b.rang + b.numero + '.png'"
                    >
                      ⬇ Télécharger PNG
                    </a>

                    <button
                      type="button"
                      class="secondaire"
                      (click)="partagerOuCopier(b)"
                    >
                      {{ billetCopieId() === b.id ? '✅ Code JWT copié !' : '🔗 Partager / Copier code' }}
                    </button>

                    @if (partageNatifDisponible) {
                      <button
                        type="button"
                        class="lien-jwt"
                        title="Copier directement le jeton JWT signé dans le presse-papiers"
                        (click)="copierJwt(b)"
                      >
                        {{ billetCopieId() === b.id ? '✔ Copié' : '📋 Copier JWT' }}
                      </button>
                    }

                    @if (b.statut === 'VALIDE' && peutDemanderRemboursement(b.reservationId)) {
                      <button
                        type="button"
                        class="secondaire danger"
                        (click)="ouvrirFormulaireRemboursement(b.reservationId, 'billet-' + b.id)"
                      >
                        💸 Demander un remboursement
                      </button>
                    } @else {
                      @if (demandeActivePourReservation(b.reservationId); as dem) {
                        <button
                          type="button"
                          class="lien-suivi-remb"
                          (click)="onglet.set('remboursements')"
                        >
                          {{ dem.statut === 'EN_ATTENTE' ? '⏳ Remboursement en attente →' : '💸 Voir le remboursement →' }}
                        </button>
                      }
                    }
                  </div>

                  @if (cibleFormulaireId() === 'billet-' + b.id) {
                    <form (ngSubmit)="soumettreDemandeRemboursement()" class="form-remboursement-inline">
                      <label [for]="'motif-billet-' + b.id">
                        Motif de votre demande de remboursement (s’applique à toute la réservation)
                      </label>
                      <textarea
                        [id]="'motif-billet-' + b.id"
                        name="motifRemboursementBillet"
                        rows="2"
                        required
                        maxlength="500"
                        placeholder="Ex. Empêchement professionnel, déplacement imprévu…"
                        [(ngModel)]="motifRemboursement"
                        [disabled]="envoiRemboursement()"
                      ></textarea>
                      <div class="actions-form-remb">
                        <button
                          type="submit"
                          [disabled]="envoiRemboursement() || !motifRemboursement.trim()"
                        >
                          {{ envoiRemboursement() ? '⏳ Envoi…' : 'Envoyer la demande' }}
                        </button>
                        <button
                          type="button"
                          class="secondaire"
                          [disabled]="envoiRemboursement()"
                          (click)="fermerFormulaireRemboursement()"
                        >
                          Annuler
                        </button>
                      </div>
                    </form>
                  }
                </div>
              </div>

              <div class="billet-qr">
                <div class="cadre-qr">
                  <img
                    [src]="b.qrCodeDataUrl"
                    [alt]="'QR Billet ' + b.rang + b.numero"
                    width="200"
                    height="200"
                  />
                </div>
                <div class="legende-qr">
                  <strong>{{ b.rang }}{{ b.numero }}</strong> · {{ b.categorie }}
                </div>
              </div>
            </article>
          }
        </div>
      }
    } @else if (onglet() === 'reservations') {
      @if (reservations().length === 0) {
        <section class="carte vide">
          <p>Vous n’avez encore aucune réservation.</p>
          <a class="btn" routerLink="/">Parcourir les événements</a>
        </section>
      } @else {
        @for (r of reservations(); track r.id) {
          <article class="carte bloc-res">
            <div class="ligne-res">
              <div>
                <h2>{{ r.evenementTitre }}</h2>
                <p class="meta">
                  {{ r.createdAt | date: 'dd/MM/yyyy HH:mm' }} ·
                  {{ r.lignes.length }} place(s) ·
                  <strong>{{ r.montantTotal | number }} FCFA</strong>
                </p>
                <div class="badges-res">
                  <app-badge-statut [statut]="r.statut" />
                  @if (demandeActivePourReservation(r.id); as dem) {
                    <button
                      type="button"
                      class="lien-suivi-remb"
                      (click)="onglet.set('remboursements')"
                    >
                      {{ dem.statut === 'EN_ATTENTE' ? '⏳ Demande de remboursement en attente' : '💸 Remboursement accordé' }}
                    </button>
                  }
                </div>
              </div>

              <div class="droite">
                @if (r.statut === 'EN_ATTENTE') {
                  <app-compte-a-rebours
                    [expiresAt]="r.expiresAt"
                    [serveurMaintenant]="r.serveurMaintenant"
                    (expire)="charger()"
                  />
                  <a class="btn" [routerLink]="['/client/reservations', r.id]">Payer</a>
                } @else {
                  @if (r.statut === 'PAYEE' && peutDemanderRemboursement(r.id)) {
                    <button
                      type="button"
                      class="secondaire danger"
                      (click)="ouvrirFormulaireRemboursement(r.id, 'res-' + r.id)"
                    >
                      Demander un remboursement
                    </button>
                  }
                  <a class="btn secondaire" [routerLink]="['/client/reservations', r.id]">Détail</a>
                }
              </div>
            </div>

            @if (cibleFormulaireId() === 'res-' + r.id) {
              <form (ngSubmit)="soumettreDemandeRemboursement()" class="form-remboursement-inline">
                <label [for]="'motif-res-' + r.id">
                  Motif de la demande de remboursement ({{ r.lignes.length }} place(s) — {{ r.montantTotal | number }} FCFA)
                </label>
                <textarea
                  [id]="'motif-res-' + r.id"
                  name="motifRemboursementRes"
                  rows="2"
                  required
                  maxlength="500"
                  placeholder="Indiquez brièvement la raison de votre demande…"
                  [(ngModel)]="motifRemboursement"
                  [disabled]="envoiRemboursement()"
                ></textarea>
                <div class="actions-form-remb">
                  <button
                    type="submit"
                    [disabled]="envoiRemboursement() || !motifRemboursement.trim()"
                  >
                    {{ envoiRemboursement() ? '⏳ Envoi…' : 'Envoyer la demande' }}
                  </button>
                  <button
                    type="button"
                    class="secondaire"
                    [disabled]="envoiRemboursement()"
                    (click)="fermerFormulaireRemboursement()"
                  >
                    Annuler
                  </button>
                </div>
              </form>
            }
          </article>
        }
      }
    } @else {
      @if (remboursements().length === 0) {
        <section class="carte vide">
          <p>Vous n’avez effectué aucune demande de remboursement.</p>
          <p class="sous-titre">
            Pour demander un remboursement, rendez-vous sur une réservation payée ou un billet valide.
          </p>
        </section>
      } @else {
        <div class="liste-remboursements">
          @for (d of remboursements(); track d.id) {
            <article
              class="carte carte-remboursement"
              [class.remb-attente]="d.statut === 'EN_ATTENTE'"
              [class.remb-ok]="d.statut === 'APPROUVEE'"
              [class.remb-ko]="d.statut === 'REFUSEE'"
            >
              <div class="remb-haut">
                <div>
                  <h2>{{ d.evenementTitre }}</h2>
                  <p class="meta">
                    Demande du {{ d.createdAt | date: 'dd/MM/yyyy à HH:mm' }} ·
                    {{ d.nbPlaces }} place(s) (<strong>{{ d.placesResume }}</strong>) ·
                    Montant : <strong>{{ d.montant | number }} FCFA</strong>
                  </p>
                </div>
                <app-badge-statut
                  [statut]="d.statut"
                  [texte]="d.statut === 'EN_ATTENTE' ? 'En attente' : undefined"
                />
              </div>

              <p class="remb-motif">
                <strong>Votre motif :</strong> {{ d.motif }}
              </p>

              @if (d.processedAt) {
                <div class="remb-reponse">
                  <span>
                    Décision enregistrée le {{ d.processedAt | date: 'dd/MM/yyyy à HH:mm' }}
                  </span>
                  @if (d.commentaireOrganisateur) {
                    <p class="note-orga">
                      💬 Réponse de l’organisateur : « {{ d.commentaireOrganisateur }} »
                    </p>
                  }
                </div>
              } @else {
                <p class="remb-info-attente">
                  ⏳ Votre demande est en cours d’examen par l’organisateur de l’événement.
                </p>
              }
            </article>
          }
        </div>
      }
    }
  `,
  styles: `
    .entete-client {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      flex-wrap: wrap;
    }
    h1 { margin: 0 0 6px; }
    .sous-titre { margin: 0; color: #52606d; font-size: 14px; }
    .lien-mailpit {
      font-size: 13px;
      color: #475569;
      text-decoration: none;
      background: #f8fafc;
      border: 1px solid var(--bord);
      padding: 6px 12px;
      border-radius: 999px;
      white-space: nowrap;
    }
    .lien-mailpit:hover { border-color: var(--vert); color: var(--vert); }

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
    }
    .onglet:hover { color: var(--texte); background: #eef2f6; }
    .onglet.actif {
      color: var(--vert);
      border-bottom-color: var(--vert);
      background: #fff;
    }

    .confirmation {
      background: #f0fdf4;
      border-color: #86efac;
      color: #166534;
      font-weight: 600;
    }

    .vide p { margin: 0 0 12px; }
    .alerte-attente { color: #854d0e; background: #fef9c3; padding: 8px 12px; border-radius: 6px; display: inline-block; }
    .actions-vide { display: flex; gap: 10px; flex-wrap: wrap; }

    .liste-billets { display: flex; flex-direction: column; gap: 18px; }
    .carte-billet {
      display: grid;
      grid-template-columns: 220px 1fr auto;
      align-items: stretch;
      gap: 0;
      padding: 0;
      overflow: hidden;
      margin-bottom: 0;
    }
    .carte-billet.billet-inactif {
      opacity: 0.86;
    }
    .billet-photo {
      position: relative;
      min-height: 190px;
      background: #0f172a;
    }
    .billet-photo img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .billet-photo-voile {
      position: absolute;
      inset: 0;
      padding: 14px;
      background: linear-gradient(180deg, rgba(15, 23, 42, 0.35), rgba(15, 23, 42, 0.2) 45%, rgba(15, 23, 42, 0.85));
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      align-items: flex-start;
      color: #fff;
    }
    .billet-photo-bas { display: flex; flex-direction: column; gap: 2px; }
    .photo-cat { font-size: 12px; color: #fde047; font-weight: 700; }
    .photo-siege { font-size: 1.15rem; font-weight: 800; }
    .billet-infos {
      padding: 20px 22px;
      min-width: 240px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .billet-badges { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
    .categorie-tag {
      background: #f1f5f9;
      color: #334155;
      padding: 2px 10px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
    }
    .place-tag {
      background: #0f172a;
      color: #fff;
      padding: 2px 10px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 700;
    }

    .carte-billet h2 { margin: 0 0 8px; font-size: 1.3rem; }
    .billet-meta {
      margin: 0 0 8px;
      color: #334155;
      font-size: 14px;
      display: flex;
      gap: 16px;
      flex-wrap: wrap;
    }
    .billet-prix { margin: 0 0 10px; font-size: 14px; color: #1f2933; }

    .billet-jti {
      font-size: 12px;
      color: #64748b;
      margin-bottom: 12px;
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .jti-label { font-weight: 600; }
    .billet-jti code {
      background: #f1f5f9;
      color: #0f172a;
      padding: 2px 6px;
      border-radius: 4px;
      font-size: 12px;
    }
    .jti-complet {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 11px;
      color: #94a3b8;
      word-break: break-all;
    }

    .date-scan { margin: 0 0 12px; font-size: 13px; color: #075985; font-weight: 500; }

    .billet-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 4px; }
    .lien-jwt {
      background: transparent;
      color: #475569;
      font-size: 12px;
      padding: 4px 8px;
      text-decoration: underline;
    }
    .lien-suivi-remb {
      background: #fffbeb;
      color: #92400e;
      border: 1px solid #f59e0b;
      font-size: 12px;
      font-weight: 600;
      padding: 4px 10px;
      border-radius: 999px;
    }

    .billet-qr {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 20px 22px;
      background: #f8fafc;
      border-left: 2px dashed var(--bord);
    }
    .cadre-qr {
      background: #fff;
      border: 1px solid var(--bord);
      border-radius: 10px;
      padding: 8px;
      line-height: 0;
    }
    .legende-qr { margin-top: 8px; font-size: 13px; color: #334155; text-align: center; }

    @media (max-width: 820px) {
      .carte-billet {
        grid-template-columns: 1fr;
      }
      .billet-qr {
        width: 100%;
        border-left: none;
        border-top: 2px dashed var(--bord);
      }
    }

    .bloc-res { display: flex; flex-direction: column; gap: 12px; }
    .ligne-res { display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; }
    .ligne-res h2 { margin: 0 0 4px; font-size: 1.1rem; }
    .meta { margin: 0 0 8px; font-size: 13px; color: #52606d; }
    .badges-res { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .droite { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }

    .form-remboursement-inline {
      margin-top: 12px;
      padding: 14px;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .form-remboursement-inline label {
      font-size: 13px;
      font-weight: 600;
      color: #1e293b;
    }
    .form-remboursement-inline textarea {
      padding: 8px 12px;
      border: 1px solid var(--bord);
      border-radius: 6px;
      font-size: 14px;
      font-family: inherit;
      resize: vertical;
    }
    .actions-form-remb { display: flex; gap: 8px; flex-wrap: wrap; }

    .liste-remboursements { display: flex; flex-direction: column; gap: 12px; }
    .carte-remboursement { margin-bottom: 0; border-left: 4px solid #cbd5e1; }
    .remb-attente { border-left-color: #d97706; }
    .remb-ok { border-left-color: #16a34a; }
    .remb-ko { border-left-color: #dc2626; }
    .remb-haut {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      flex-wrap: wrap;
    }
    .remb-haut h2 { margin: 0 0 4px; font-size: 1.12rem; }
    .remb-motif {
      margin: 6px 0 10px;
      padding: 8px 12px;
      background: #f8fafc;
      border-radius: 6px;
      font-size: 14px;
      color: #334155;
    }
    .remb-reponse { font-size: 13px; color: #475569; }
    .note-orga { margin: 6px 0 0; color: #0f172a; font-weight: 500; }
    .remb-info-attente { margin: 0; font-size: 13px; color: #92400e; }

    button.danger { color: var(--rouge); border-color: var(--rouge); }
    a.btn { display: inline-block; text-decoration: none; }
    a.btn.secondaire { background: #fff; color: var(--vert); border: 1px solid var(--vert); }
  `,
})
export class MesBilletsComponent implements OnInit, OnDestroy {
  private readonly api = inject(ApiService);

  protected readonly onglet = signal<OngletClient>('billets');
  protected readonly billets = signal<BilletVue[]>([]);
  protected readonly reservations = signal<ReservationVue[]>([]);
  protected readonly remboursements = signal<DemandeRemboursementVue[]>([]);
  protected readonly chargement = signal(true);
  protected readonly erreur = signal<string | null>(null);
  protected readonly confirmation = signal<string | null>(null);
  protected readonly billetCopieId = signal<string | null>(null);

  protected readonly reservationEnDemandeId = signal<string | null>(null);
  protected readonly cibleFormulaireId = signal<string | null>(null);
  protected readonly envoiRemboursement = signal(false);
  protected motifRemboursement = '';

  protected readonly reservationsEnAttente = computed(
    () => this.reservations().filter((r) => r.statut === 'EN_ATTENTE').length,
  );

  protected readonly partageNatifDisponible =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  private timerCopie?: ReturnType<typeof setTimeout>;

  ngOnInit(): void {
    this.charger();
  }

  ngOnDestroy(): void {
    clearTimeout(this.timerCopie);
  }

  protected charger(): void {
    this.erreur.set(null);
    forkJoin({
      billets: this.api.mesBillets(),
      reservations: this.api.mesReservations(),
      remboursements: this.api.mesRemboursements(),
    }).subscribe({
      next: ({ billets, reservations, remboursements }) => {
        this.billets.set(billets);
        this.reservations.set(reservations);
        this.remboursements.set(remboursements);
        this.chargement.set(false);
      },
      error: (err: unknown) => {
        this.erreur.set(messageErreur(err, 'Impossible de charger votre espace client'));
        this.chargement.set(false);
      },
    });
  }

  protected demandeActivePourReservation(
    reservationId: string,
  ): DemandeRemboursementVue | undefined {
    return this.remboursements().find(
      (d) =>
        d.reservationId === reservationId &&
        (d.statut === 'EN_ATTENTE' || d.statut === 'APPROUVEE'),
    );
  }

  protected peutDemanderRemboursement(reservationId: string): boolean {
    if (this.demandeActivePourReservation(reservationId)) {
      return false;
    }
    const billetsRes = this.billets().filter((b) => b.reservationId === reservationId);
    if (billetsRes.length > 0 && billetsRes.some((b) => b.statut !== 'VALIDE')) {
      return false;
    }
    return true;
  }

  protected ouvrirFormulaireRemboursement(reservationId: string, cibleId: string): void {
    this.erreur.set(null);
    this.confirmation.set(null);
    this.motifRemboursement = '';
    this.reservationEnDemandeId.set(reservationId);
    this.cibleFormulaireId.set(cibleId);
  }

  protected fermerFormulaireRemboursement(): void {
    this.reservationEnDemandeId.set(null);
    this.cibleFormulaireId.set(null);
    this.motifRemboursement = '';
  }

  protected soumettreDemandeRemboursement(): void {
    const reservationId = this.reservationEnDemandeId();
    const motif = this.motifRemboursement.trim();
    if (!reservationId || !motif || this.envoiRemboursement()) return;

    this.envoiRemboursement.set(true);
    this.erreur.set(null);
    this.api.demanderRemboursement(reservationId, motif).subscribe({
      next: (demande) => {
        this.envoiRemboursement.set(false);
        this.reservationEnDemandeId.set(null);
        this.cibleFormulaireId.set(null);
        this.motifRemboursement = '';
        this.confirmation.set(
          `Votre demande de remboursement pour « ${demande.evenementTitre} » (${demande.placesResume}) a bien été enregistrée.`,
        );
        this.onglet.set('remboursements');
        this.charger();
      },
      error: (err: unknown) => {
        this.envoiRemboursement.set(false);
        this.erreur.set(messageErreur(err, 'Impossible d’enregistrer votre demande de remboursement'));
      },
    });
  }

  protected jtiCourt(jti: string): string {
    return jti.length > 8 ? `${jti.slice(0, 8)}…` : jti;
  }

  protected metaType(b: BilletVue) {
    return metaTypeEvenement(b.evenementType);
  }

  protected visuelBillet(b: BilletVue): string {
    return visuelEvenement(b.evenementImageUrl, b.evenementType);
  }

  protected async partagerOuCopier(b: BilletVue): Promise<void> {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `Billet ${b.evenementTitre} — Place ${b.rang}${b.numero}`,
          text: b.qrPayload,
        });
        return;
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
      }
    }
    await this.copierJwt(b);
  }

  protected async copierJwt(b: BilletVue): Promise<void> {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(b.qrPayload);
        this.afficherFeedbackCopie(b.id);
      } else {
        this.erreur.set('Presse-papiers indisponible sur ce navigateur');
      }
    } catch {
      this.erreur.set('Impossible de copier le code dans le presse-papiers');
    }
  }

  private afficherFeedbackCopie(billetId: string): void {
    this.billetCopieId.set(billetId);
    clearTimeout(this.timerCopie);
    this.timerCopie = setTimeout(() => {
      if (this.billetCopieId() === billetId) {
        this.billetCopieId.set(null);
      }
    }, 2000);
  }
}
