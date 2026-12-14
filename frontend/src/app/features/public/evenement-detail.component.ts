import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, NgZone, OnDestroy, OnInit, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ApiService, messageErreur } from '../../core/api/api.service';
import {
  CategorieVue,
  EvenementDetail,
  PlaceStatut,
  PlaceVue,
  metaTypeEvenement,
  visuelEvenement,
} from '../../core/api/models';
import { memoriserJetonCommande } from '../../core/api/jetons-commande';
import { AuthService } from '../../core/auth/auth.service';

interface RangGroupe {
  rang: string;
  places: PlaceVue[];
}

@Component({
  selector: 'app-evenement-detail',
  imports: [RouterLink, DatePipe, DecimalPipe],
  template: `
    <p class="fil-retour"><a routerLink="/">← Retour au catalogue des événements</a></p>

    @if (chargement()) {
      <section class="carte">Chargement du plan des places…</section>
    } @else {
      @if (evenement(); as ev) {
        <section class="carte banniere-evt">
          <div class="banniere-visuel">
            <img [src]="visuel(ev)" [alt]="ev.titre" />
            <span class="badge-type">
              {{ metaType(ev).icone }} {{ metaType(ev).libelle }}
            </span>
          </div>

          <div class="banniere-infos">
            <div>
              <div class="banniere-meta-haut">
                <span class="date-evt">📅 {{ ev.dateDebut | date: 'EEEE d MMMM yyyy à HH:mm' }}</span>
                <span class="statut-flux" [class.en-direct]="sseConnecte()">
                  {{ sseConnecte() ? '● Temps réel actif' : '↻ Actualisation auto (5 s)' }}
                </span>
              </div>

              <h1>{{ ev.titre }}</h1>
              <p class="lieu-evt">📍 {{ ev.lieu }}</p>

              @if (ev.description) {
                <p class="desc-evt">{{ ev.description }}</p>
              }
            </div>

            <div class="garanties">
              <span>🔒 Verrouillage atomique zéro survente</span>
              <span>🎟️ Billet QR nominatif signé RS256</span>
            </div>
          </div>
        </section>

        @if (alerte()) {
          <section class="carte banniere-erreur" role="alert">
            <strong>⚠️ {{ alerte() }}</strong>
          </section>
        }

        <div class="disposition">
          <div class="colonne-plan">
            <section class="carte legende">
              <div class="legende-items">
                <span><i class="pastille libre"></i> Libre</span>
                <span><i class="pastille choisie"></i> Votre sélection</span>
                <span><i class="pastille bloquee"></i> Bloquée (10 min)</span>
                <span><i class="pastille vendue"></i> Réservée / Vendue</span>
              </div>
              <small class="legende-aide">Jusqu’à 6 places par réservation</small>
            </section>

            <div class="scene">★ {{ metaType(ev).sceneLibelle }} ★</div>

            @for (cat of ev.categories; track cat.id) {
              <section class="carte bloc-categorie">
                <div class="entete-cat">
                  <h2>{{ cat.nom }}</h2>
                  <span class="cat-tarif">
                    <strong>{{ cat.prix | number }} FCFA</strong>
                    <small>{{ libresParCategorie().get(cat.id) ?? 0 }} / {{ cat.capacite }} libres</small>
                  </span>
                </div>

                <div class="rangs">
                  @for (g of rangsParCategorie().get(cat.id) ?? []; track g.rang) {
                    <div class="ligne-rang">
                      <span class="etiquette-rang">{{ g.rang }}</span>
                      <div class="places">
                        @for (p of g.places; track p.id) {
                          <button
                            type="button"
                            class="siege"
                            [class.libre]="p.statut === 'LIBRE' && !estSelectionnee(p.id)"
                            [class.choisie]="estSelectionnee(p.id)"
                            [class.bloquee]="p.statut === 'BLOQUEE'"
                            [class.vendue]="p.statut === 'VENDUE'"
                            [disabled]="p.statut !== 'LIBRE'"
                            [title]="cat.nom + ' — Place ' + p.rang + p.numero + ' (' + p.statut + ')'"
                            (click)="basculerPlace(p, cat)"
                          >
                            {{ p.numero }}
                          </button>
                        }
                      </div>
                    </div>
                  }
                </div>
              </section>
            }
          </div>

          <aside class="panier carte">
            <div class="panier-entete">
              <h2>Votre sélection</h2>
              <span class="compteur-places">{{ selectionIds().length }} / 6</span>
            </div>

            @if (placesSelectionnees().length === 0) {
              <p class="aide">
                Cliquez sur les places vertes du plan pour composer votre réservation.
              </p>
            } @else {
              <ul class="liste-panier">
                @for (item of placesSelectionnees(); track item.place.id) {
                  <li>
                    <div>
                      <strong>Place {{ item.place.rang }}{{ item.place.numero }}</strong>
                      <small>{{ item.categorie.nom }}</small>
                    </div>
                    <div class="ligne-droite">
                      <span>{{ item.categorie.prix | number }} FCFA</span>
                      <button
                        type="button"
                        class="retirer-btn"
                        title="Retirer cette place"
                        (click)="basculerPlace(item.place, item.categorie)"
                      >
                        ✕
                      </button>
                    </div>
                  </li>
                }
              </ul>

              <div class="total">
                <span>Total à régler</span>
                <strong>{{ totalSelection() | number }} FCFA</strong>
              </div>

              <div class="moyens-paiement">
                <span>Wave Sénégal</span>
                <span>Orange Money</span>
              </div>

              @if (!auth.isLoggedIn()) {
                <button
                  type="button"
                  class="pleine-largeur"
                  [disabled]="enCours()"
                  (click)="reserverSansCompte()"
                >
                  {{ enCours() ? 'Réservation en cours…' : 'Acheter mes billets →' }}
                </button>
                <p class="aide-invite">
                  Places gardées 10 min · billets reçus par WhatsApp ou par e-mail.
                </p>
              } @else if (!auth.hasRole('CLIENT')) {
                <p class="erreur">Seul un compte CLIENT peut réserver des places.</p>
              } @else {
                <button
                  type="button"
                  class="pleine-largeur"
                  [disabled]="enCours()"
                  (click)="confirmerReservation()"
                >
                  {{ enCours() ? 'Blocage en cours…' : 'Bloquer ces places (10 min) →' }}
                </button>
              }
            }
          </aside>
        </div>
      } @else {
        <section class="carte erreur">{{ erreur() ?? 'Événement introuvable' }}</section>
      }
    }
  `,
  styles: `
    .fil-retour {
      margin: 0 0 14px;
      font-size: 13.5px;
      font-weight: 600;
    }
    .fil-retour a { text-decoration: none; }
    .fil-retour a:hover { text-decoration: underline; }

    .banniere-evt {
      padding: 0;
      overflow: hidden;
      display: grid;
      grid-template-columns: 380px 1fr;
    }
    @media (max-width: 860px) {
      .banniere-evt { grid-template-columns: 1fr; }
    }
    .banniere-visuel {
      position: relative;
      min-height: 220px;
      background: #0f172a;
    }
    .banniere-visuel img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .badge-type {
      position: absolute;
      top: 14px;
      left: 14px;
      padding: 5px 12px;
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.78);
      color: #fff;
      backdrop-filter: blur(6px);
      font-size: 12px;
      font-weight: 700;
    }

    .banniere-infos {
      padding: 22px 24px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 16px;
    }
    .banniere-meta-haut {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
      margin-bottom: 8px;
    }
    .date-evt {
      font-size: 13px;
      font-weight: 700;
      color: var(--vert-fonce);
      text-transform: capitalize;
    }
    .statut-flux {
      font-size: 12px;
      padding: 4px 10px;
      border-radius: 999px;
      background: #fef9c3;
      color: #854d0e;
      font-weight: 700;
    }
    .statut-flux.en-direct {
      background: #dcfce7;
      color: #166534;
    }
    .banniere-infos h1 {
      margin: 0 0 6px;
      font-size: 1.55rem;
      line-height: 1.25;
    }
    .lieu-evt {
      margin: 0 0 10px;
      font-size: 13.5px;
      font-weight: 600;
      color: var(--texte-secondaire);
    }
    .desc-evt {
      margin: 0;
      font-size: 13.5px;
      color: var(--texte-secondaire);
      line-height: 1.55;
    }
    .garanties {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      padding-top: 12px;
      border-top: 1px solid var(--bord);
    }
    .garanties span {
      font-size: 12px;
      font-weight: 600;
      padding: 5px 10px;
      border-radius: 8px;
      background: #f8fafc;
      border: 1px solid var(--bord);
      color: var(--texte-secondaire);
    }

    .banniere-erreur {
      border-color: var(--rouge);
      background: #fff5f5;
      color: var(--rouge);
    }

    .disposition {
      display: grid;
      grid-template-columns: 1fr 330px;
      gap: 18px;
      align-items: start;
    }
    @media (max-width: 940px) {
      .disposition { grid-template-columns: 1fr; }
    }

    .legende {
      padding: 14px 18px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
    }
    .legende-items {
      display: flex;
      gap: 16px;
      flex-wrap: wrap;
      font-size: 13px;
      font-weight: 500;
    }
    .legende-aide {
      font-size: 12px;
      color: var(--texte-secondaire);
    }
    .pastille {
      display: inline-block;
      width: 13px;
      height: 13px;
      border-radius: 4px;
      vertical-align: middle;
      margin-right: 5px;
    }
    .pastille.libre { background: #059669; }
    .pastille.choisie { background: #2563eb; }
    .pastille.bloquee { background: #f59e0b; }
    .pastille.vendue { background: #cbd5e1; }

    .scene {
      text-align: center;
      font-weight: 800;
      letter-spacing: 1.6px;
      font-size: 12px;
      padding: 11px 16px;
      margin-bottom: 16px;
      background: linear-gradient(90deg, #0f172a, #1e293b, #0f172a);
      color: #fde047;
      border-radius: 10px 10px 26px 26px;
      box-shadow: 0 4px 12px rgba(15, 23, 42, 0.15);
    }

    .entete-cat {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      margin-bottom: 14px;
      flex-wrap: wrap;
      gap: 8px;
    }
    .entete-cat h2 {
      margin: 0;
      font-size: 1.05rem;
    }
    .cat-tarif {
      display: flex;
      align-items: baseline;
      gap: 8px;
      font-size: 14px;
    }
    .cat-tarif strong {
      color: var(--vert-fonce);
    }
    .cat-tarif small {
      color: var(--texte-secondaire);
      font-size: 12.5px;
    }

    .rangs {
      display: flex;
      flex-direction: column;
      gap: 6px;
      overflow-x: auto;
      padding-bottom: 4px;
    }
    .ligne-rang {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .etiquette-rang {
      width: 26px;
      font-weight: 700;
      font-size: 12px;
      color: var(--texte-secondaire);
      flex-shrink: 0;
    }
    .places {
      display: flex;
      gap: 5px;
      flex-wrap: nowrap;
    }
    .siege {
      width: 29px;
      height: 29px;
      padding: 0;
      font-size: 11px;
      font-weight: 700;
      border-radius: 6px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .siege.libre {
      background: #059669;
      color: #fff;
    }
    .siege.libre:hover {
      background: #047857;
    }
    .siege.choisie {
      background: #2563eb;
      color: #fff;
      outline: 2px solid #93c5fd;
    }
    .siege.bloquee {
      background: #f59e0b;
      color: #fff;
      cursor: not-allowed;
      opacity: 0.85;
    }
    .siege.vendue {
      background: #e2e8f0;
      color: #64748b;
      cursor: not-allowed;
    }

    .panier {
      position: sticky;
      top: 82px;
    }
    .panier-entete {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding-bottom: 12px;
      border-bottom: 1px solid var(--bord);
      margin-bottom: 12px;
    }
    .panier-entete h2 {
      margin: 0;
      font-size: 1.08rem;
    }
    .compteur-places {
      padding: 2px 10px;
      border-radius: 999px;
      background: var(--vert-clair);
      color: var(--vert-fonce);
      font-size: 12px;
      font-weight: 800;
    }
    .aide {
      color: var(--texte-secondaire);
      font-size: 13.5px;
      margin: 8px 0;
    }
    .liste-panier {
      list-style: none;
      padding: 0;
      margin: 0 0 14px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .liste-panier li {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 8px 10px;
      border-radius: 10px;
      background: #f8fafc;
      border: 1px solid var(--bord);
      font-size: 13px;
    }
    .liste-panier li small {
      display: block;
      color: var(--texte-secondaire);
      font-size: 11.5px;
    }
    .ligne-droite {
      display: flex;
      align-items: center;
      gap: 8px;
      font-weight: 700;
    }
    .retirer-btn {
      background: transparent;
      color: var(--rouge);
      padding: 2px 5px;
      font-size: 12px;
    }
    .retirer-btn:hover:not(:disabled) {
      background: #fee2e2;
      transform: none;
    }
    .total {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      font-size: 1rem;
      padding-top: 12px;
      border-top: 1px solid var(--bord);
      margin-bottom: 12px;
    }
    .total strong {
      font-size: 1.2rem;
      color: var(--vert-fonce);
    }
    .moyens-paiement {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      margin-bottom: 14px;
    }
    .moyens-paiement span {
      text-align: center;
      padding: 6px 8px;
      border-radius: 8px;
      background: #f8fafc;
      border: 1px solid var(--bord);
      font-size: 12px;
      font-weight: 600;
      color: var(--texte-secondaire);
    }
    .pleine-largeur {
      width: 100%;
      padding: 12px;
      font-weight: 700;
    }
    .aide-invite {
      margin: 8px 0 10px;
      text-align: center;
      font-size: 12.5px;
      color: var(--texte-secondaire);
    }
  `,
})
export class EvenementDetailComponent implements OnInit, OnDestroy {
  /** Injecté par le routeur via withComponentInputBinding(). */
  readonly id = input.required<string>();

  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly zone = inject(NgZone);

  protected readonly evenement = signal<EvenementDetail | null>(null);
  protected readonly plan = signal<PlaceVue[]>([]);
  protected readonly selectionIds = signal<string[]>([]);
  protected readonly chargement = signal(true);
  protected readonly enCours = signal(false);
  protected readonly erreur = signal<string | null>(null);
  protected readonly alerte = signal<string | null>(null);
  protected readonly sseConnecte = signal(false);

  private sourceSse?: EventSource;
  private pollTimer?: ReturnType<typeof setInterval>;

  protected readonly libresParCategorie = computed(() => {
    const m = new Map<string, number>();
    for (const p of this.plan()) {
      if (p.statut === 'LIBRE') m.set(p.categorieId, (m.get(p.categorieId) ?? 0) + 1);
    }
    return m;
  });

  protected readonly rangsParCategorie = computed(() => {
    const resultat = new Map<string, RangGroupe[]>();
    for (const p of this.plan()) {
      let groupes = resultat.get(p.categorieId);
      if (!groupes) {
        groupes = [];
        resultat.set(p.categorieId, groupes);
      }
      let dernier = groupes[groupes.length - 1];
      if (!dernier || dernier.rang !== p.rang) {
        dernier = { rang: p.rang, places: [] };
        groupes.push(dernier);
      }
      dernier.places.push(p);
    }
    return resultat;
  });

  protected readonly placesSelectionnees = computed(() => {
    const ev = this.evenement();
    if (!ev) return [];
    const cats = new Map(ev.categories.map((c) => [c.id, c]));
    const parId = new Map(this.plan().map((p) => [p.id, p]));
    return this.selectionIds()
      .map((pid) => {
        const place = parId.get(pid);
        const categorie = place ? cats.get(place.categorieId) : undefined;
        return place && categorie ? { place, categorie } : null;
      })
      .filter((x): x is { place: PlaceVue; categorie: CategorieVue } => x !== null);
  });

  protected readonly totalSelection = computed(() =>
    this.placesSelectionnees().reduce((acc, x) => acc + x.categorie.prix, 0),
  );

  ngOnInit(): void {
    const evtId = this.id();
    this.api.evenement(evtId).subscribe({
      next: (ev) => {
        this.evenement.set(ev);
        this.chargerPlan(evtId);
        this.connecterTempsReel(evtId);
      },
      error: (err: unknown) => {
        this.erreur.set(messageErreur(err, 'Événement introuvable'));
        this.chargement.set(false);
      },
    });
  }

  ngOnDestroy(): void {
    this.sourceSse?.close();
    clearInterval(this.pollTimer);
  }

  protected metaType(ev: EvenementDetail) {
    return metaTypeEvenement(ev.typeEvenement);
  }

  protected visuel(ev: EvenementDetail): string {
    return visuelEvenement(ev.imageUrl, ev.typeEvenement);
  }

  protected estSelectionnee(placeId: string): boolean {
    return this.selectionIds().includes(placeId);
  }

  protected basculerPlace(place: PlaceVue, _cat: CategorieVue): void {
    this.alerte.set(null);
    const actuelles = this.selectionIds();
    if (actuelles.includes(place.id)) {
      this.selectionIds.set(actuelles.filter((x) => x !== place.id));
      return;
    }
    if (actuelles.length >= 6) {
      this.alerte.set('Vous pouvez sélectionner au maximum 6 places par réservation.');
      return;
    }
    this.selectionIds.set([...actuelles, place.id]);
  }

  protected reserverSansCompte(): void {
    const ids = this.selectionIds();
    if (ids.length === 0 || this.enCours()) return;
    this.enCours.set(true);
    this.alerte.set(null);
    this.api.reserverInvite(this.id(), ids).subscribe({
      next: (commande) => {
        this.enCours.set(false);
        memoriserJetonCommande(commande.reservation.id, commande.jetonAcces);
        this.router.navigate(['/commande', commande.reservation.id]);
      },
      error: (err: unknown) => {
        this.enCours.set(false);
        this.alerte.set(messageErreur(err, 'Cette place vient d’être prise.'));
        this.chargerPlan(this.id());
      },
    });
  }

  protected confirmerReservation(): void {
    const ids = this.selectionIds();
    if (ids.length === 0 || this.enCours()) return;
    this.enCours.set(true);
    this.alerte.set(null);
    this.api.reserver(this.id(), ids).subscribe({
      next: (res) => {
        this.enCours.set(false);
        this.router.navigate(['/client/reservations', res.id]);
      },
      error: (err: unknown) => {
        this.enCours.set(false);
        this.alerte.set(messageErreur(err, 'Cette place vient d’être prise.'));
        this.chargerPlan(this.id());
      },
    });
  }

  private chargerPlan(evtId: string): void {
    this.api.plan(evtId).subscribe({
      next: (places) => {
        this.plan.set(places);
        this.chargement.set(false);
        this.purgerSelectionIndisponible(places);
      },
      error: (err: unknown) => {
        this.erreur.set(messageErreur(err, 'Impossible de charger le plan des places'));
        this.chargement.set(false);
      },
    });
  }

  /** SSE principal + fallback polling 5 s si le flux se coupe. */
  private connecterTempsReel(evtId: string): void {
    if (typeof EventSource === 'undefined') {
      this.demarrerPolling(evtId);
      return;
    }
    const es = new EventSource(`/api/evenements/${evtId}/places/stream`);
    this.sourceSse = es;

    es.addEventListener('connecte', () => {
      this.zone.run(() => {
        this.sseConnecte.set(true);
        this.arreterPolling();
      });
    });

    es.addEventListener('places', (event: MessageEvent<string>) => {
      this.zone.run(() => {
        try {
          const diffs = JSON.parse(event.data) as PlaceStatut[];
          this.appliquerDiffs(diffs);
        } catch {
          // ignore payload mal formé
        }
      });
    });

    es.onerror = () => {
      this.zone.run(() => {
        this.sseConnecte.set(false);
        this.demarrerPolling(evtId);
      });
    };
  }

  private appliquerDiffs(diffs: PlaceStatut[]): void {
    if (diffs.length === 0) return;
    const maj = new Map(diffs.map((d) => [d.id, d.statut]));
    const nouveauPlan = this.plan().map((p) => {
      const st = maj.get(p.id);
      return st ? { ...p, statut: st } : p;
    });
    this.plan.set(nouveauPlan);
    this.purgerSelectionIndisponible(nouveauPlan);
  }

  private purgerSelectionIndisponible(places: PlaceVue[]): void {
    const libres = new Set(places.filter((p) => p.statut === 'LIBRE').map((p) => p.id));
    const avant = this.selectionIds();
    const apres = avant.filter((id) => libres.has(id));
    if (apres.length < avant.length) {
      this.selectionIds.set(apres);
      this.alerte.set('Une place que vous aviez sélectionnée vient d’être prise par un autre participant.');
    }
  }

  private demarrerPolling(evtId: string): void {
    if (this.pollTimer) return;
    this.pollTimer = setInterval(() => this.chargerPlan(evtId), 5000);
  }

  private arreterPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = undefined;
    }
  }
}
