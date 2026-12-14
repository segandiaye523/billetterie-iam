import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService, messageErreur } from '../../core/api/api.service';
import { BandeauSponsorsComponent } from '../../shared/bandeau-sponsors.component';
import {
  EvenementResume,
  SponsorPublicVue,
  TYPES_EVENEMENT,
  TypeEvenement,
  metaTypeEvenement,
  visuelEvenement,
} from '../../core/api/models';

@Component({
  selector: 'app-catalogue',
  imports: [RouterLink, FormsModule, DatePipe, DecimalPipe, BandeauSponsorsComponent],
  template: `
    <section class="vitrine" aria-labelledby="titre-accueil">
      <div class="vitrine-haut">
        <div class="vitrine-texte">
          <span class="surtitre">Billetterie officielle</span>
          <h1 id="titre-accueil">Vos places pour les plus beaux événements du Sénégal</h1>
          <p>
            Galas, conférences, concerts, festivals et rencontres sportives : choisissez votre place
            sur le plan, payez avec Wave ou Orange Money et recevez un billet QR infalsifiable.
          </p>
        </div>
        <ul class="garanties" aria-label="Nos garanties">
          <li><strong>0</strong><span>survente, places garanties</span></li>
          <li><strong>QR</strong><span>billets signés numériquement</span></li>
          <li><strong>10 min</strong><span>pour payer, places bloquées</span></li>
        </ul>
      </div>

      @if (sponsors().length > 0) {
        <div class="vitrine-partenaires">
          <div class="partenaires-entete">
            <span>Ils nous accompagnent</span>
            <a routerLink="/partenaires">Tous nos partenaires →</a>
          </div>
          <app-bandeau-sponsors [sponsors]="sponsors()" />
        </div>
      }
    </section>

    <section class="carte barre-filtres" aria-label="Filtrer les événements">
      <div class="filtres-champs">
        <div class="champ-recherche">
          <span class="icone-loupe" aria-hidden="true">🔍</span>
          <input
            type="search"
            placeholder="Rechercher un gala, séminaire, artiste, spectacle, lieu…"
            [ngModel]="recherche()"
            (ngModelChange)="recherche.set($event)"
          />
        </div>

        <select [ngModel]="lieuFiltre()" (ngModelChange)="lieuFiltre.set($event)">
          <option value="">📍 Tous les lieux</option>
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

      <div class="filtres-bas">
        <div class="pilules-types" role="tablist" aria-label="Filtrer par catégorie d'événement">
          <button
            type="button"
            class="pilule"
            [class.active]="typeFiltre() === 'TOUS'"
            (click)="typeFiltre.set('TOUS')"
          >
            Tous ({{ evenements().length }})
          </button>
          @for (t of typesCatalogue; track t.code) {
            <button
              type="button"
              class="pilule"
              [class.active]="typeFiltre() === t.code"
              (click)="typeFiltre.set(t.code)"
            >
              {{ t.icone }} {{ t.libelle }}
            </button>
          }
        </div>

        <div class="paiements-badges">
          <span>Paiement instantané :</span>
          <strong class="tag-wave">Wave</strong>
          <strong class="tag-om">Orange Money</strong>
        </div>
      </div>
    </section>

    @if (erreur()) {
      <p class="carte erreur">{{ erreur() }}</p>
    }

    @if (chargement()) {
      <p class="carte">Chargement du catalogue…</p>
    } @else if (evenementsFiltres().length === 0) {
      <section class="carte etat-vide">
        <p>Aucun événement publié ne correspond à vos critères.</p>
        <button type="button" class="secondaire" (click)="reinitialiserFiltres()">
          Réinitialiser les filtres
        </button>
      </section>
    } @else {
      <div class="grille">
        @for (ev of evenementsFiltres(); track ev.id) {
          <article class="carte-evt">
            <a class="visuel-lien" [routerLink]="['/evenements', ev.id]">
              <div class="cadre-photo">
                <img [src]="visuel(ev)" [alt]="ev.titre" loading="lazy" />
                <div class="voile-photo"></div>

                <span class="badge-categorie">
                  {{ metaType(ev.typeEvenement).icone }}
                  {{ metaType(ev.typeEvenement).libelle }}
                </span>

                <span
                  class="badge-affluence"
                  [class.complet]="ev.placesDisponibles === 0"
                  [class.urgent]="ev.placesDisponibles > 0 && tauxReserve(ev) >= 70"
                >
                  @if (ev.placesDisponibles === 0) {
                    Complet
                  } @else if (tauxReserve(ev) >= 70) {
                    Dernières places
                  } @else {
                    En vente
                  }
                </span>

                <div class="photo-bas">
                  <span>📅 {{ ev.dateDebut | date: 'EEE d MMM yyyy · HH:mm' }}</span>
                </div>
              </div>
            </a>

            <div class="corps-evt">
              <div>
                <h2>
                  <a [routerLink]="['/evenements', ev.id]">{{ ev.titre }}</a>
                </h2>
                <p class="lieu">📍 {{ ev.lieu }}</p>
              </div>

              <div class="jauge-bloc">
                <div class="jauge-texte">
                  <span [class.complet]="ev.placesDisponibles === 0">
                    @if (ev.placesDisponibles > 0) {
                      {{ ev.placesDisponibles | number }} / {{ ev.capaciteTotale | number }} places libres
                    } @else {
                      Complet
                    }
                  </span>
                  <strong>{{ tauxReserve(ev) }} % réservé</strong>
                </div>
                <div class="jauge-rail">
                  <div class="jauge-barre" [style.width.%]="tauxReserve(ev)"></div>
                </div>
              </div>

              <div class="pied-evt">
                <div>
                  @if (ev.prixMin !== null) {
                    <span class="prix-label">À partir de</span>
                    <strong class="prix-montant">{{ ev.prixMin | number }} FCFA</strong>
                  }
                </div>
                <a class="btn" [routerLink]="['/evenements', ev.id]">Choisir ma place →</a>
              </div>
            </div>
          </article>
        }
      </div>
    }
  `,
  styles: `
    .vitrine {
      border-radius: 20px;
      overflow: hidden;
      margin-bottom: 20px;
      background: var(--surface);
      border: 1px solid var(--bord);
      box-shadow: 0 16px 36px -18px rgba(15, 23, 42, 0.35);
    }
    .vitrine-haut {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 28px;
      flex-wrap: wrap;
      padding: 34px 32px 30px;
      color: #fff;
      background:
        radial-gradient(800px 280px at 100% 0%, rgba(16, 185, 129, 0.30), transparent 60%),
        radial-gradient(500px 220px at 0% 100%, rgba(251, 191, 36, 0.14), transparent 60%),
        linear-gradient(120deg, #0b1324 0%, #10213f 100%);
    }
    .vitrine-texte { max-width: 640px; }
    .surtitre {
      font-size: 12px;
      font-weight: 800;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: #6ee7b7;
    }
    .vitrine-texte h1 {
      margin: 8px 0 10px;
      font-size: clamp(1.55rem, 3vw, 2.25rem);
      line-height: 1.15;
      letter-spacing: -0.02em;
    }
    .vitrine-texte p { margin: 0; color: #cbd5e1; font-size: 14.5px; line-height: 1.6; }
    .garanties {
      display: flex;
      gap: 10px;
      margin: 0;
      padding: 0;
      list-style: none;
      flex-wrap: wrap;
    }
    .garanties li {
      display: flex;
      flex-direction: column;
      min-width: 128px;
      padding: 12px 14px;
      border-radius: 12px;
      background: rgba(255, 255, 255, 0.07);
      border: 1px solid rgba(255, 255, 255, 0.14);
    }
    .garanties strong { font-size: 1.25rem; color: #fde68a; line-height: 1.2; }
    .garanties span { font-size: 12px; color: #cbd5e1; }
    .vitrine-partenaires { padding: 16px 0 20px; }
    @media (max-width: 560px) {
      .garanties { flex-wrap: nowrap; gap: 6px; }
      .garanties li { flex: 1; min-width: 0; padding: 9px 10px; }
      .garanties strong { font-size: 1.05rem; }
      .garanties span { font-size: 11px; line-height: 1.3; }
    }
    .partenaires-entete {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      padding: 0 32px 12px;
      font-size: 11.5px;
      font-weight: 800;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--texte-secondaire);
    }
    .partenaires-entete a {
      font-size: 12.5px;
      letter-spacing: 0;
      text-transform: none;
      text-decoration: none;
      font-weight: 700;
    }
    .partenaires-entete a:hover { text-decoration: underline; }


    .barre-filtres {
      padding: 18px 20px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .filtres-champs {
      display: grid;
      grid-template-columns: 1fr auto auto;
      gap: 10px;
    }
    @media (max-width: 760px) {
      .filtres-champs { grid-template-columns: 1fr; }
    }
    .champ-recherche {
      position: relative;
      display: flex;
      align-items: center;
    }
    .icone-loupe {
      position: absolute;
      left: 12px;
      font-size: 13px;
      pointer-events: none;
    }
    .champ-recherche input {
      width: 100%;
      padding-left: 36px;
    }
    input,
    select {
      padding: 10px 13px;
      border: 1px solid var(--bord);
      border-radius: 11px;
      font-size: 13.5px;
      background: #f8fafc;
      color: var(--texte);
      font-family: inherit;
    }
    input:focus,
    select:focus {
      outline: none;
      border-color: var(--vert);
      background: #fff;
    }

    .filtres-bas {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
    }
    .pilules-types {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
    }
    .pilule {
      padding: 6px 12px;
      border-radius: 999px;
      font-size: 12.5px;
      font-weight: 600;
      background: #f8fafc;
      color: var(--texte-secondaire);
      border: 1px solid var(--bord);
    }
    .pilule:hover:not(:disabled) {
      background: #eef2f6;
      color: var(--texte);
      transform: none;
    }
    .pilule.active {
      background: var(--vert);
      color: #fff;
      border-color: var(--vert);
    }

    .paiements-badges {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      color: var(--texte-secondaire);
    }
    .tag-wave {
      padding: 2px 8px;
      border-radius: 6px;
      background: #e0f2fe;
      color: #0369a1;
      font-size: 11.5px;
    }
    .tag-om {
      padding: 2px 8px;
      border-radius: 6px;
      background: #ffedd5;
      color: #c2410c;
      font-size: 11.5px;
    }

    .etat-vide {
      text-align: center;
      padding: 36px 20px;
    }
    .etat-vide p { margin: 0 0 14px; color: var(--texte-secondaire); }

    .grille {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(330px, 1fr));
      gap: 20px;
    }
    .carte-evt {
      background: #fff;
      border: 1px solid var(--bord);
      border-radius: 18px;
      overflow: hidden;
      box-shadow: var(--ombre-carte);
      display: flex;
      flex-direction: column;
      transition: transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease;
    }
    .carte-evt:hover {
      transform: translateY(-3px);
      border-color: rgba(5, 150, 105, 0.45);
      box-shadow: 0 14px 28px -10px rgba(15, 23, 42, 0.14);
    }
    .visuel-lien {
      display: block;
      text-decoration: none;
    }
    .cadre-photo {
      position: relative;
      height: 196px;
      overflow: hidden;
      background: #0f172a;
    }
    .cadre-photo img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      transition: transform 0.35s ease;
    }
    .carte-evt:hover .cadre-photo img {
      transform: scale(1.04);
    }
    .voile-photo {
      position: absolute;
      inset: 0;
      background: linear-gradient(
        180deg,
        rgba(15, 23, 42, 0.32) 0%,
        rgba(15, 23, 42, 0.08) 45%,
        rgba(15, 23, 42, 0.82) 100%
      );
    }
    .badge-categorie {
      position: absolute;
      top: 12px;
      left: 12px;
      padding: 4px 10px;
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.72);
      color: #fff;
      backdrop-filter: blur(6px);
      font-size: 11.5px;
      font-weight: 700;
    }
    .badge-affluence {
      position: absolute;
      top: 12px;
      right: 12px;
      padding: 4px 10px;
      border-radius: 999px;
      background: #10b981;
      color: #042f2e;
      font-size: 11.5px;
      font-weight: 800;
    }
    .badge-affluence.urgent {
      background: #fbbf24;
      color: #0f172a;
    }
    .badge-affluence.complet {
      background: #dc2626;
      color: #fff;
    }
    .photo-bas {
      position: absolute;
      bottom: 10px;
      left: 14px;
      right: 14px;
      color: #f8fafc;
      font-size: 12.5px;
      font-weight: 600;
    }

    .corps-evt {
      padding: 18px;
      flex: 1;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 14px;
    }
    .corps-evt h2 {
      margin: 0 0 6px;
      font-size: 1.12rem;
      line-height: 1.32;
    }
    .corps-evt h2 a {
      color: var(--texte);
      text-decoration: none;
    }
    .corps-evt h2 a:hover {
      color: var(--vert);
    }
    .lieu {
      margin: 0;
      font-size: 13px;
      color: var(--texte-secondaire);
    }

    .jauge-bloc {
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .jauge-texte {
      display: flex;
      justify-content: space-between;
      font-size: 12px;
      color: var(--texte-secondaire);
    }
    .jauge-texte strong { color: var(--texte); }
    .jauge-texte .complet { color: var(--rouge); font-weight: 700; }
    .jauge-rail {
      height: 6px;
      border-radius: 999px;
      background: #e2e8f0;
      overflow: hidden;
    }
    .jauge-barre {
      height: 100%;
      border-radius: 999px;
      background: linear-gradient(90deg, #059669, #10b981);
    }

    .pied-evt {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-top: 1px solid var(--bord);
      padding-top: 13px;
      gap: 10px;
    }
    .prix-label {
      display: block;
      font-size: 11.5px;
      color: var(--texte-secondaire);
    }
    .prix-montant {
      font-size: 1.02rem;
      font-weight: 800;
      color: var(--vert-fonce);
    }
    a.btn { text-decoration: none; }
  `,
})
export class CatalogueComponent implements OnInit {
  private readonly api = inject(ApiService);

  protected readonly typesCatalogue = TYPES_EVENEMENT.filter((t) => t.code !== 'AUTRE');

  protected readonly evenements = signal<EvenementResume[]>([]);
  protected readonly chargement = signal(true);
  protected readonly erreur = signal<string | null>(null);
  protected readonly sponsors = signal<SponsorPublicVue[]>([]);

  protected readonly recherche = signal('');
  protected readonly lieuFiltre = signal('');
  protected readonly dateFiltre = signal('');
  protected readonly typeFiltre = signal<'TOUS' | TypeEvenement>('TOUS');

  protected readonly lieuxDisponibles = computed(() =>
    Array.from(new Set(this.evenements().map((e) => e.lieu))).sort(),
  );

  protected readonly evenementsFiltres = computed(() => {
    const q = this.recherche().trim().toLowerCase();
    const lieu = this.lieuFiltre();
    const dateMin = this.dateFiltre();
    const type = this.typeFiltre();
    return this.evenements().filter((e) => {
      if (type !== 'TOUS' && e.typeEvenement !== type) return false;
      if (
        q &&
        !e.titre.toLowerCase().includes(q) &&
        !e.lieu.toLowerCase().includes(q) &&
        !metaTypeEvenement(e.typeEvenement).libelle.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (lieu && e.lieu !== lieu) return false;
      if (dateMin && e.dateDebut.slice(0, 10) < dateMin) return false;
      return true;
    });
  });

  ngOnInit(): void {
    // Le bandeau des partenaires est secondaire : en cas d'erreur, la page reste utilisable sans lui.
    this.api.sponsors().subscribe({ next: (liste) => this.sponsors.set(liste), error: () => this.sponsors.set([]) });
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

  protected metaType(type?: TypeEvenement | null) {
    return metaTypeEvenement(type);
  }

  protected visuel(ev: EvenementResume): string {
    return visuelEvenement(ev.imageUrl, ev.typeEvenement);
  }

  protected tauxReserve(ev: EvenementResume): number {
    if (ev.capaciteTotale <= 0) return 0;
    const pris = Math.max(0, ev.capaciteTotale - ev.placesDisponibles);
    return Math.min(100, Math.round((pris / ev.capaciteTotale) * 100));
  }

  protected reinitialiserFiltres(): void {
    this.recherche.set('');
    this.lieuFiltre.set('');
    this.dateFiltre.set('');
    this.typeFiltre.set('TOUS');
  }
}
