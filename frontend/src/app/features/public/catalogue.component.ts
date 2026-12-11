import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService, messageErreur } from '../../core/api/api.service';
import { EvenementResume } from '../../core/api/models';

@Component({
  selector: 'app-catalogue',
  imports: [RouterLink, FormsModule, DatePipe, DecimalPipe],
  template: `
    <section class="hero carte">
      <div>
        <h1>Événements au Sénégal</h1>
        <p>Concerts, matchs et spectacles — réservez vos places garanties sans survente.</p>
      </div>
      <div class="filtres">
        <input
          type="search"
          placeholder="Rechercher un artiste, match, titre…"
          [ngModel]="recherche()"
          (ngModelChange)="recherche.set($event)"
        />
        <select [ngModel]="lieuFiltre()" (ngModelChange)="lieuFiltre.set($event)">
          <option value="">Tous les lieux</option>
          @for (l of lieuxDisponibles(); track l) {
            <option [value]="l">{{ l }}</option>
          }
        </select>
        <input
          type="date"
          [ngModel]="dateFiltre()"
          (ngModelChange)="dateFiltre.set($event)"
          title="À partir de cette date"
        />
      </div>
    </section>

    @if (erreur()) {
      <p class="carte erreur">{{ erreur() }}</p>
    }

    @if (chargement()) {
      <p class="carte">Chargement du catalogue…</p>
    } @else if (evenementsFiltres().length === 0) {
      <section class="carte">
        <p>Aucun événement publié ne correspond à vos critères.</p>
      </section>
    } @else {
      <div class="grille">
        @for (ev of evenementsFiltres(); track ev.id) {
          <article class="carte carte-evt">
            <div class="meta">
              <span class="date">{{ ev.dateDebut | date: 'EEE d MMM yyyy · HH:mm' }}</span>
              <span class="lieu">📍 {{ ev.lieu }}</span>
            </div>
            <h2>{{ ev.titre }}</h2>
            <div class="pied">
              <div>
                @if (ev.prixMin !== null) {
                  <div class="prix">Dès <strong>{{ ev.prixMin | number }} FCFA</strong></div>
                }
                <div class="dispo" [class.complet]="ev.placesDisponibles === 0">
                  @if (ev.placesDisponibles > 0) {
                    {{ ev.placesDisponibles }} / {{ ev.capaciteTotale }} places libres
                  } @else {
                    Complet
                  }
                </div>
              </div>
              <a class="btn" [routerLink]="['/evenements', ev.id]">Voir le plan</a>
            </div>
          </article>
        }
      </div>
    }
  `,
  styles: `
    .hero h1 { margin: 0 0 6px; }
    .hero p { margin: 0 0 16px; color: #52606d; }
    .filtres {
      display: grid;
      grid-template-columns: 1fr auto auto;
      gap: 10px;
    }
    @media (max-width: 700px) {
      .filtres { grid-template-columns: 1fr; }
    }
    input, select {
      padding: 9px 12px;
      border: 1px solid var(--bord);
      border-radius: 6px;
      font-size: 14px;
    }
    .grille {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
      gap: 16px;
    }
    .carte-evt {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      margin-bottom: 0;
    }
    .meta { display: flex; flex-direction: column; gap: 4px; font-size: 13px; color: #52606d; }
    .date { color: var(--vert); font-weight: 600; }
    h2 { margin: 10px 0 16px; font-size: 1.2rem; }
    .pied {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-top: 1px solid var(--bord);
      padding-top: 12px;
    }
    .prix { font-size: 14px; }
    .dispo { font-size: 12px; color: #52606d; }
    .dispo.complet { color: var(--rouge); font-weight: 600; }
    a.btn { text-decoration: none; }
  `,
})
export class CatalogueComponent implements OnInit {
  private readonly api = inject(ApiService);

  protected readonly evenements = signal<EvenementResume[]>([]);
  protected readonly chargement = signal(true);
  protected readonly erreur = signal<string | null>(null);

  protected readonly recherche = signal('');
  protected readonly lieuFiltre = signal('');
  protected readonly dateFiltre = signal('');

  protected readonly lieuxDisponibles = computed(() =>
    Array.from(new Set(this.evenements().map((e) => e.lieu))).sort(),
  );

  protected readonly evenementsFiltres = computed(() => {
    const q = this.recherche().trim().toLowerCase();
    const lieu = this.lieuFiltre();
    const dateMin = this.dateFiltre();
    return this.evenements().filter((e) => {
      if (q && !e.titre.toLowerCase().includes(q) && !e.lieu.toLowerCase().includes(q)) return false;
      if (lieu && e.lieu !== lieu) return false;
      if (dateMin && e.dateDebut.slice(0, 10) < dateMin) return false;
      return true;
    });
  });

  ngOnInit(): void {
    this.api.catalogue().subscribe({
      next: (liste) => {
        this.evenements.set(liste);
        this.chargement.set(false);
      },
      error: (err: unknown) => {
        this.erreur.set(messageErreur(err, 'Impossible de charger le catalogue'));
        this.chargement.set(false);
      },
    });
  }
}
