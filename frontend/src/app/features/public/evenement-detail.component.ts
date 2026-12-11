import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, NgZone, OnDestroy, OnInit, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ApiService, messageErreur } from '../../core/api/api.service';
import { CategorieVue, EvenementDetail, PlaceStatut, PlaceVue } from '../../core/api/models';
import { AuthService } from '../../core/auth/auth.service';

interface RangGroupe {
  rang: string;
  places: PlaceVue[];
}

@Component({
  selector: 'app-evenement-detail',
  imports: [RouterLink, DatePipe, DecimalPipe],
  template: `
    <p><a routerLink="/">← Retour au catalogue</a></p>

    @if (chargement()) {
      <section class="carte">Chargement du plan de salle…</section>
    } @else {
      @if (evenement(); as ev) {
      <section class="carte entete">
        <div>
          <h1>{{ ev.titre }}</h1>
          <p class="sous">{{ ev.dateDebut | date: 'EEEE d MMMM yyyy à HH:mm' }} · 📍 {{ ev.lieu }}</p>
          @if (ev.description) {
            <p>{{ ev.description }}</p>
          }
        </div>
        <div class="statut-flux" [class.en-direct]="sseConnecte()">
          {{ sseConnecte() ? '● Temps réel actif' : '↻ Actualisation auto (5 s)' }}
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
            <span><i class="pastille libre"></i> Libre</span>
            <span><i class="pastille choisie"></i> Votre sélection</span>
            <span><i class="pastille bloquee"></i> Bloquée (10 min)</span>
            <span><i class="pastille vendue"></i> Vendue</span>
          </section>

          <div class="scene">SCÈNE / TERRAIN</div>

          @for (cat of ev.categories; track cat.id) {
            <section class="carte bloc-categorie">
              <div class="entete-cat">
                <h2>{{ cat.nom }}</h2>
                <span>
                  <strong>{{ cat.prix | number }} FCFA</strong> ·
                  {{ libresParCategorie().get(cat.id) ?? 0 }} / {{ cat.capacite }} libres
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
          <h2>Votre sélection ({{ selectionIds().length }}/6)</h2>
          @if (placesSelectionnees().length === 0) {
            <p class="aide">Cliquez sur les places vertes du plan pour les ajouter à votre panier.</p>
          } @else {
            <ul class="liste-panier">
              @for (item of placesSelectionnees(); track item.place.id) {
                <li>
                  <span>{{ item.categorie.nom }} — <strong>{{ item.place.rang }}{{ item.place.numero }}</strong></span>
                  <span>{{ item.categorie.prix | number }} FCFA</span>
                </li>
              }
            </ul>
            <div class="total">
              <span>Total</span>
              <strong>{{ totalSelection() | number }} FCFA</strong>
            </div>

            @if (!auth.isLoggedIn()) {
              <button type="button" class="pleine-largeur" (click)="seConnecterPourReserver()">
                Se connecter pour réserver
              </button>
            } @else if (!auth.hasRole('CLIENT')) {
              <p class="erreur">Seul un compte CLIENT peut réserver des places.</p>
            } @else {
              <button
                type="button"
                class="pleine-largeur"
                [disabled]="enCours()"
                (click)="confirmerReservation()"
              >
                {{ enCours() ? 'Blocage en cours…' : 'Bloquer ces places (10 min)' }}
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
    .entete { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
    .entete h1 { margin: 0 0 6px; }
    .sous { margin: 0; color: #52606d; }
    .statut-flux { font-size: 12px; padding: 4px 10px; border-radius: 999px; background: #fef9c3; color: #854d0e; font-weight: 600; }
    .statut-flux.en-direct { background: #dcfce7; color: #166534; }
    .banniere-erreur { border-color: var(--rouge); background: #fff5f5; color: var(--rouge); }
    .disposition { display: grid; grid-template-columns: 1fr 310px; gap: 16px; align-items: start; }
    @media (max-width: 900px) { .disposition { grid-template-columns: 1fr; } }
    .legende { display: flex; gap: 16px; flex-wrap: wrap; font-size: 13px; }
    .pastille { display: inline-block; width: 12px; height: 12px; border-radius: 3px; vertical-align: middle; margin-right: 4px; }
    .pastille.libre { background: #16a34a; }
    .pastille.choisie { background: #1d4ed8; }
    .pastille.bloquee { background: #f59e0b; }
    .pastille.vendue { background: #9ca3af; }
    .scene {
      text-align: center; font-weight: 700; letter-spacing: 2px; font-size: 12px;
      padding: 8px; margin-bottom: 16px; background: #102a43; color: #fff; border-radius: 6px;
    }
    .entete-cat { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 12px; flex-wrap: wrap; }
    .entete-cat h2 { margin: 0; font-size: 1.05rem; }
    .rangs { display: flex; flex-direction: column; gap: 6px; overflow-x: auto; }
    .ligne-rang { display: flex; align-items: center; gap: 8px; }
    .etiquette-rang { width: 26px; font-weight: 700; font-size: 12px; color: #52606d; flex-shrink: 0; }
    .places { display: flex; gap: 4px; flex-wrap: nowrap; }
    .siege {
      width: 28px; height: 28px; padding: 0; font-size: 11px; font-weight: 600;
      border-radius: 5px; display: inline-flex; align-items: center; justify-content: center;
    }
    .siege.libre { background: #16a34a; color: #fff; }
    .siege.libre:hover { background: #15803d; }
    .siege.choisie { background: #1d4ed8; color: #fff; outline: 2px solid #93c5fd; }
    .siege.bloquee { background: #f59e0b; color: #fff; cursor: not-allowed; opacity: 0.85; }
    .siege.vendue { background: #cbd5e1; color: #64748b; cursor: not-allowed; }
    .panier { position: sticky; top: 16px; }
    .panier h2 { margin-top: 0; font-size: 1.1rem; }
    .aide { color: #52606d; font-size: 14px; }
    .liste-panier { list-style: none; padding: 0; margin: 0 0 12px; }
    .liste-panier li { display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px solid var(--bord); font-size: 14px; }
    .total { display: flex; justify-content: space-between; font-size: 1.05rem; margin: 12px 0 16px; }
    .pleine-largeur { width: 100%; padding: 11px; font-weight: 600; }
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

  protected seConnecterPourReserver(): void {
    this.auth.login(`/evenements/${this.id()}`);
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
      this.alerte.set('Une place que vous aviez sélectionnée vient d’être prise par un autre client.');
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
