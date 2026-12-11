import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { ApiService, messageErreur } from '../../../core/api/api.service';
import {
  OperateurPaiement,
  PaiementInitieVue,
  ReservationVue,
  WebhookResultatVue,
} from '../../../core/api/models';
import { BadgeStatutComponent } from '../../../shared/badge-statut.component';
import { CompteAReboursComponent } from '../../../shared/compte-a-rebours.component';

interface PreuveIdempotence {
  cle: string;
  appels: [WebhookResultatVue, WebhookResultatVue];
}

@Component({
  selector: 'app-reservation-detail',
  imports: [
    RouterLink,
    FormsModule,
    DatePipe,
    DecimalPipe,
    BadgeStatutComponent,
    CompteAReboursComponent,
  ],
  template: `
    <p><a routerLink="/client">← Mes billets & réservations</a></p>

    @if (chargement()) {
      <section class="carte">Chargement de la réservation…</section>
    } @else {
      @if (reservation(); as r) {
        <section class="carte entete">
          <div>
            <h1>{{ r.evenementTitre }}</h1>
            <p class="meta">
              Réservation du {{ r.createdAt | date: 'dd/MM/yyyy à HH:mm' }} ·
              <app-badge-statut [statut]="r.statut" />
            </p>
          </div>

          @if (r.statut === 'EN_ATTENTE') {
            <div class="bloc-chrono">
              <div class="libelle">Places bloquées pendant</div>
              <app-compte-a-rebours
                [expiresAt]="r.expiresAt"
                [serveurMaintenant]="r.serveurMaintenant"
                (expire)="surExpiration()"
              />
            </div>
          }
        </section>

        @if (erreur()) {
          <section class="carte banniere-erreur">{{ erreur() }}</section>
        }

        @if (r.statut === 'PAYEE') {
          <section class="carte banniere-succes">
            <div class="succes-texte">
              <h2>✅ Paiement confirmé !</h2>
              <p>
                Paiement confirmé ! Vos billets QR signés ont été générés et envoyés par e-mail.
              </p>
            </div>
            <div class="actions">
              <a class="btn" routerLink="/client">Voir mes billets QR</a>
              <a class="btn secondaire" href="/mail/" target="_blank" rel="noopener">
                📬 Ouvrir la boîte e-mail de démo
              </a>
            </div>
          </section>
        }

        @if (preuveIdempotence(); as preuve) {
          <section class="carte encart-idempotence">
            <h3>🔁 Preuve d’idempotence du webhook (2 appels parallèles)</h3>
            <p class="meta-idem">
              Clé d’idempotence partagée : <code>{{ preuve.cle }}</code>
            </p>
            <div class="grille-idem">
              @for (res of preuve.appels; track $index) {
                <div class="appel-idem" [class.traite]="res.statut === 'TRAITE'" [class.deja]="res.statut === 'DEJA_TRAITE'">
                  <div class="appel-titre">Webhook parallèle #{{ $index + 1 }}</div>
                  <div class="appel-statut">
                    Statut : <strong>{{ res.statut }}</strong>
                  </div>
                  <div class="appel-billets">
                    Billets générés lors de cet appel : <strong>{{ res.billetsGeneres }}</strong>
                  </div>
                </div>
              }
            </div>
            <p class="conclusion-idem">
              ✔ Un seul appel a été exécuté (<code>TRAITE</code>) tandis que le doublon a retourné
              <code>DEJA_TRAITE</code> sans créer de billets en double.
            </p>
          </section>
        }

        <section class="carte">
          <h2>Places réservées ({{ r.lignes.length }})</h2>
          <ul class="lignes">
            @for (l of r.lignes; track l.placeId) {
              <li>
                <span>{{ l.categorie }} — Place <strong>{{ l.rang }}{{ l.numero }}</strong></span>
                <strong>{{ l.prix | number }} FCFA</strong>
              </li>
            }
          </ul>
          <div class="total">
            <span>Montant total</span>
            <strong>{{ r.montantTotal | number }} FCFA</strong>
          </div>

          @if (r.statut === 'EN_ATTENTE') {
            @if (echecPaiement()) {
              <div class="alerte-refus">
                <strong>❌ Échec du paiement mobile :</strong> {{ echecPaiement() }}
              </div>
            }

            @if (paiementInitie(); as p) {
              <div class="simulateur" [class.wave]="p.operateur === 'WAVE'" [class.om]="p.operateur === 'ORANGE_MONEY'">
                <div class="sim-entete">
                  <div>
                    <span class="pastille-op" [class.wave]="p.operateur === 'WAVE'" [class.om]="p.operateur === 'ORANGE_MONEY'">
                      {{ libelleOperateur(p.operateur) }}
                    </span>
                    <h3>Simulateur Mobile Money ({{ libelleOperateur(p.operateur) }})</h3>
                  </div>
                  <app-badge-statut [statut]="p.statut" />
                </div>

                <div class="sim-details">
                  <div><span>Référence opérateur :</span> <code>{{ p.referenceExterne }}</code></div>
                  <div><span>Mobile débité :</span> <strong>{{ p.telephoneMasque }}</strong></div>
                  <div><span>Montant à valider :</span> <strong>{{ p.montant | number }} FCFA</strong></div>
                </div>

                <p class="sim-aide">
                  Simulez la réponse du client sur son téléphone (envoi d’un webhook signé HMAC-SHA256 vers l’API) :
                </p>

                <div class="sim-actions">
                  <button
                    type="button"
                    class="btn-sim succes"
                    [disabled]="enCours()"
                    (click)="confirmerSimple(p)"
                  >
                    ✅ Confirmer sur le téléphone (Webhook signé HMAC)
                  </button>

                  <button
                    type="button"
                    class="btn-sim idempotence"
                    [disabled]="enCours()"
                    (click)="testerIdempotence(p)"
                  >
                    🔁 Tester l'idempotence (envoyer 2x le même webhook)
                  </button>

                  <button
                    type="button"
                    class="btn-sim refus"
                    [disabled]="enCours()"
                    (click)="simulerRefus(p)"
                  >
                    ❌ Simuler un refus / solde insuffisant
                  </button>
                </div>

                <div class="sim-pied">
                  <button
                    type="button"
                    class="lien-bouton"
                    [disabled]="enCours()"
                    (click)="changerMoyenPaiement()"
                  >
                    ← Changer d’opérateur ou de numéro
                  </button>
                </div>
              </div>
            } @else {
              <div class="encart-paiement">
                <h3>💳 Paiement Mobile Money</h3>
                <p class="sous-titre">
                  Choisissez votre opérateur mobile sénégalais pour régler votre réservation :
                </p>

                <div class="choix-operateurs">
                  <button
                    type="button"
                    class="carte-op wave"
                    [class.selectionne]="operateur() === 'WAVE'"
                    (click)="choisirOperateur('WAVE')"
                  >
                    <span class="puce-op wave">Wave</span>
                    <span class="desc-op">Paiement mobile instantané</span>
                  </button>

                  <button
                    type="button"
                    class="carte-op om"
                    [class.selectionne]="operateur() === 'ORANGE_MONEY'"
                    (click)="choisirOperateur('ORANGE_MONEY')"
                  >
                    <span class="puce-op om">Orange Money</span>
                    <span class="desc-op">Paiement mobile Orange Sénégal</span>
                  </button>
                </div>

                <div class="champ-tel">
                  <label for="telephone-mobile">Numéro de téléphone mobile (9 chiffres)</label>
                  <div class="groupe-tel">
                    <span class="indicatif">🇸🇳 +221</span>
                    <input
                      id="telephone-mobile"
                      type="tel"
                      name="telephone"
                      placeholder="77 123 45 67"
                      autocomplete="tel-national"
                      [ngModel]="telephone()"
                      (ngModelChange)="surChangementTelephone($event)"
                    />
                  </div>
                  @if (telephone().trim().length > 0 && !telephoneValide()) {
                    <span class="indice-erreur">
                      Saisissez un numéro mobile sénégalais valide à 9 chiffres (ex. 77 123 45 67).
                    </span>
                  }
                </div>

                <div class="actions-paiement">
                  <button
                    type="button"
                    class="btn-payer"
                    [class.wave]="operateur() === 'WAVE'"
                    [class.om]="operateur() === 'ORANGE_MONEY'"
                    [disabled]="!telephoneValide() || enCours()"
                    (click)="initierPaiement()"
                  >
                    @if (enCours()) {
                      Initiation en cours…
                    } @else {
                      Payer {{ r.montantTotal | number }} FCFA
                    }
                  </button>
                </div>
              </div>
            }

            <div class="actions actions-bas">
              <button
                type="button"
                class="secondaire danger"
                [disabled]="enCours()"
                (click)="annuler()"
              >
                {{ enCours() ? 'Traitement…' : 'Annuler et libérer les places' }}
              </button>
              <a class="btn secondaire" [routerLink]="['/evenements', r.evenementId]">Retour au plan</a>
            </div>
          } @else if (r.statut === 'EXPIREE' || r.statut === 'ANNULEE') {
            <p class="aide">
              Les places ont été remises en vente automatiquement.
              <a [routerLink]="['/evenements', r.evenementId]">Sélectionner de nouvelles places</a>.
            </p>
          }
        </section>
      } @else {
        <section class="carte banniere-erreur">{{ erreur() ?? 'Réservation introuvable' }}</section>
      }
    }
  `,
  styles: `
    .entete { display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; }
    .entete h1 { margin: 0 0 6px; }
    .meta { margin: 0; color: #52606d; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .bloc-chrono { text-align: right; background: #f0fdf4; border: 1px solid #bbf7d0; padding: 10px 16px; border-radius: 8px; }
    .bloc-chrono .libelle { font-size: 12px; color: #166534; }

    .banniere-erreur { background: #fef2f2; border-color: #fecaca; color: #991b1b; font-weight: 500; }

    .banniere-succes {
      background: #f0fdf4;
      border: 2px solid #22c55e;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      flex-wrap: wrap;
    }
    .succes-texte h2 { margin: 0 0 6px; color: #14532d; font-size: 1.25rem; }
    .succes-texte p { margin: 0; color: #166534; }

    .encart-idempotence { background: #eff6ff; border: 1px solid #93c5fd; }
    .encart-idempotence h3 { margin: 0 0 8px; color: #1e3a8a; font-size: 1.05rem; }
    .meta-idem { margin: 0 0 12px; font-size: 13px; color: #1e40af; }
    .meta-idem code { background: #dbeafe; padding: 2px 6px; border-radius: 4px; }
    .grille-idem { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
    .appel-idem { background: #fff; border: 1px solid #bfdbfe; border-radius: 8px; padding: 12px; font-size: 13px; }
    .appel-idem.traite { border-left: 4px solid #16a34a; }
    .appel-idem.deja { border-left: 4px solid #2563eb; }
    .appel-titre { font-weight: 700; margin-bottom: 4px; color: #1f2933; }
    .conclusion-idem { margin: 12px 0 0; font-size: 13px; color: #1e3a8a; font-weight: 500; }

    .lignes { list-style: none; padding: 0; margin: 0; }
    .lignes li { display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px solid var(--bord); }
    .total { display: flex; justify-content: space-between; font-size: 1.15rem; margin: 14px 0; }

    .alerte-refus {
      background: #fef2f2;
      border: 1px solid #fca5a5;
      color: #991b1b;
      padding: 12px 14px;
      border-radius: 8px;
      margin: 12px 0;
      font-size: 14px;
    }

    .encart-paiement {
      background: #f8fafc;
      border: 1px solid var(--bord);
      border-radius: 10px;
      padding: 18px;
      margin-top: 14px;
    }
    .encart-paiement h3 { margin: 0 0 4px; font-size: 1.1rem; }
    .sous-titre { margin: 0 0 14px; font-size: 14px; color: #52606d; }

    .choix-operateurs { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; margin-bottom: 16px; }
    .carte-op {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 6px;
      padding: 14px;
      border-radius: 10px;
      background: #fff;
      color: var(--texte);
      border: 2px solid var(--bord);
      text-align: left;
      transition: border-color 0.15s, box-shadow 0.15s;
    }
    .carte-op.wave.selectionne { border-color: #1dc4ff; box-shadow: 0 0 0 3px rgba(29, 196, 255, 0.2); }
    .carte-op.om.selectionne { border-color: #ff7900; box-shadow: 0 0 0 3px rgba(255, 121, 0, 0.2); }
    .puce-op {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 999px;
      font-weight: 700;
      font-size: 13px;
    }
    .puce-op.wave { background: #1dc4ff; color: #042f40; }
    .puce-op.om { background: #ff7900; color: #fff; }
    .desc-op { font-size: 12px; color: #52606d; }

    .champ-tel { margin-bottom: 16px; }
    .champ-tel label { display: block; font-size: 13px; font-weight: 600; margin-bottom: 6px; }
    .groupe-tel { display: flex; align-items: center; max-width: 340px; }
    .indicatif {
      background: #e2e8f0;
      border: 1px solid var(--bord);
      border-right: none;
      padding: 9px 12px;
      border-radius: 6px 0 0 6px;
      font-size: 14px;
      font-weight: 600;
      color: #334155;
      white-space: nowrap;
    }
    .groupe-tel input {
      flex: 1;
      padding: 9px 12px;
      font-size: 15px;
      border: 1px solid var(--bord);
      border-radius: 0 6px 6px 0;
      font-variant-numeric: tabular-nums;
    }
    .groupe-tel input:focus { outline: 2px solid var(--vert); outline-offset: -1px; }
    .indice-erreur { display: block; margin-top: 6px; font-size: 12px; color: var(--rouge); }

    .actions-paiement { display: flex; }
    .btn-payer {
      font-size: 15px;
      font-weight: 700;
      padding: 11px 22px;
      border-radius: 8px;
    }
    .btn-payer.wave { background: #1dc4ff; color: #032b3a; }
    .btn-payer.om { background: #ff7900; color: #fff; }
    .btn-payer:disabled { opacity: 0.55; cursor: not-allowed; }

    .simulateur {
      background: #f8fafc;
      border: 2px solid #94a3b8;
      border-radius: 10px;
      padding: 18px;
      margin-top: 14px;
    }
    .simulateur.wave { border-color: #1dc4ff; background: #f0fbff; }
    .simulateur.om { border-color: #ff7900; background: #fffaf5; }
    .sim-entete { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
    .sim-entete h3 { margin: 6px 0 0; font-size: 1.1rem; }
    .pastille-op { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 11px; font-weight: 700; text-transform: uppercase; }
    .pastille-op.wave { background: #1dc4ff; color: #032b3a; }
    .pastille-op.om { background: #ff7900; color: #fff; }

    .sim-details {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
      gap: 10px;
      background: #fff;
      border: 1px solid var(--bord);
      border-radius: 8px;
      padding: 12px;
      margin: 12px 0;
      font-size: 13px;
    }
    .sim-details span { color: #52606d; display: block; font-size: 12px; }
    .sim-details code { font-weight: 700; color: #0f172a; }
    .sim-aide { margin: 0 0 12px; font-size: 13px; color: #334155; }

    .sim-actions { display: flex; flex-direction: column; gap: 10px; }
    .btn-sim {
      text-align: left;
      font-weight: 600;
      padding: 10px 14px;
      border-radius: 8px;
    }
    .btn-sim.succes { background: #15803d; color: #fff; }
    .btn-sim.idempotence { background: #1d4ed8; color: #fff; }
    .btn-sim.refus { background: #fff; color: #b91c1c; border: 1px solid #ef4444; }
    .btn-sim:disabled { opacity: 0.6; cursor: not-allowed; }

    .sim-pied { margin-top: 12px; }
    .lien-bouton {
      background: transparent;
      color: #475569;
      padding: 4px 0;
      font-size: 13px;
      text-decoration: underline;
    }

    .actions { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
    .actions-bas { margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--bord); }
    button.danger { color: var(--rouge); border-color: var(--rouge); }
    a.btn { display: inline-block; text-decoration: none; }
    a.btn.secondaire { background: #fff; color: var(--vert); border: 1px solid var(--vert); }
    .aide { color: #52606d; }
  `,
})
export class ReservationDetailComponent implements OnInit {
  readonly id = input.required<string>();

  private readonly api = inject(ApiService);
  private readonly router = inject(Router);

  protected readonly reservation = signal<ReservationVue | null>(null);
  protected readonly chargement = signal(true);
  protected readonly enCours = signal(false);
  protected readonly erreur = signal<string | null>(null);

  // État du parcours de paiement mobile simulé (F8)
  protected readonly operateur = signal<OperateurPaiement>('WAVE');
  protected readonly telephone = signal('77 123 45 67');
  protected readonly paiementInitie = signal<PaiementInitieVue | null>(null);
  protected readonly echecPaiement = signal<string | null>(null);
  protected readonly preuveIdempotence = signal<PreuveIdempotence | null>(null);

  protected readonly telephoneNettoye = computed(() =>
    this.telephone()
      .replace(/[\s.\-()]/g, '')
      .replace(/^(\+221|00221)/, ''),
  );

  protected readonly telephoneValide = computed(() => /^\d{9}$/.test(this.telephoneNettoye()));

  ngOnInit(): void {
    this.rafraichir();
  }

  protected rafraichir(): void {
    this.api.reservation(this.id()).subscribe({
      next: (r) => {
        this.reservation.set(r);
        if (r.statut !== 'EN_ATTENTE') {
          this.paiementInitie.set(null);
        }
        this.chargement.set(false);
      },
      error: (err: unknown) => {
        this.erreur.set(messageErreur(err, 'Réservation introuvable'));
        this.chargement.set(false);
      },
    });
  }

  protected surExpiration(): void {
    this.paiementInitie.set(null);
    this.echecPaiement.set(null);
    this.rafraichir();
  }

  protected choisirOperateur(op: OperateurPaiement): void {
    this.operateur.set(op);
  }

  protected surChangementTelephone(valeur: string | null | undefined): void {
    this.telephone.set(valeur ?? '');
  }

  protected libelleOperateur(op: OperateurPaiement): string {
    return op === 'WAVE' ? 'Wave' : 'Orange Money';
  }

  protected changerMoyenPaiement(): void {
    this.paiementInitie.set(null);
  }

  protected initierPaiement(): void {
    const r = this.reservation();
    if (!r || !this.telephoneValide() || this.enCours()) return;

    this.enCours.set(true);
    this.erreur.set(null);
    this.echecPaiement.set(null);
    this.preuveIdempotence.set(null);

    this.api.initierPaiement(r.id, this.operateur(), this.telephoneNettoye()).subscribe({
      next: (paiement) => {
        this.enCours.set(false);
        this.paiementInitie.set(paiement);
      },
      error: (err: unknown) => {
        this.enCours.set(false);
        this.erreur.set(messageErreur(err, 'Impossible d’initier le paiement mobile'));
        this.rafraichir();
      },
    });
  }

  protected confirmerSimple(p: PaiementInitieVue): void {
    if (this.enCours()) return;
    this.enCours.set(true);
    this.erreur.set(null);
    this.echecPaiement.set(null);

    const cleFixe = `whk-${p.paiementId}`;
    this.api.confirmerPaiementSimule(p.paiementId, 'SUCCES', cleFixe).subscribe({
      next: () => {
        this.enCours.set(false);
        this.paiementInitie.set(null);
        this.rafraichir();
      },
      error: (err: unknown) => {
        this.enCours.set(false);
        this.erreur.set(messageErreur(err, 'La confirmation du paiement a échoué'));
        this.rafraichir();
      },
    });
  }

  protected testerIdempotence(p: PaiementInitieVue): void {
    if (this.enCours()) return;
    this.enCours.set(true);
    this.erreur.set(null);
    this.echecPaiement.set(null);

    const memeCle = `idem-${p.paiementId}-${Date.now()}`;
    forkJoin([
      this.api.confirmerPaiementSimule(p.paiementId, 'SUCCES', memeCle),
      this.api.confirmerPaiementSimule(p.paiementId, 'SUCCES', memeCle),
    ]).subscribe({
      next: ([res1, res2]) => {
        this.enCours.set(false);
        this.preuveIdempotence.set({ cle: memeCle, appels: [res1, res2] });
        this.paiementInitie.set(null);
        this.rafraichir();
      },
      error: (err: unknown) => {
        this.enCours.set(false);
        this.erreur.set(messageErreur(err, 'Erreur lors du test d’idempotence du webhook'));
        this.rafraichir();
      },
    });
  }

  protected simulerRefus(p: PaiementInitieVue): void {
    if (this.enCours()) return;
    this.enCours.set(true);
    this.erreur.set(null);

    this.api.confirmerPaiementSimule(p.paiementId, 'ECHEC').subscribe({
      next: () => {
        this.enCours.set(false);
        this.paiementInitie.set(null);
        this.echecPaiement.set(
          `Transaction ${p.referenceExterne} refusée (solde insuffisant ou rejet opérateur). Vos places restent bloquées : vous pouvez réessayer tant que le compte à rebours n'est pas écoulé.`,
        );
        this.rafraichir();
      },
      error: (err: unknown) => {
        this.enCours.set(false);
        this.erreur.set(messageErreur(err, 'Erreur lors de la simulation du refus'));
        this.rafraichir();
      },
    });
  }

  protected annuler(): void {
    const r = this.reservation();
    if (!r || this.enCours()) return;
    this.enCours.set(true);
    this.erreur.set(null);
    this.api.annulerReservation(r.id).subscribe({
      next: () => {
        this.enCours.set(false);
        this.router.navigate(['/evenements', r.evenementId]);
      },
      error: (err: unknown) => {
        this.enCours.set(false);
        this.erreur.set(messageErreur(err, 'Impossible d’annuler cette réservation'));
        this.rafraichir();
      },
    });
  }
}
