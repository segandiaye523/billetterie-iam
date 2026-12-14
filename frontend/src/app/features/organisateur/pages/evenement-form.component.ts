import { Component, OnInit, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ApiService, messageErreur } from '../../../core/api/api.service';
import {
  CategorieCreation,
  TYPES_EVENEMENT,
  TypeEvenement,
  metaTypeEvenement,
  visuelEvenement,
} from '../../../core/api/models';

interface VisuelGalerie {
  libelle: string;
  url: string;
  typeSuggere: TypeEvenement;
}

@Component({
  selector: 'app-evenement-form',
  imports: [FormsModule, RouterLink],
  template: `
    <p class="fil-retour"><a routerLink="/organisateur">← Retour au tableau de bord organisateur</a></p>

    <div class="grille-edition">
      <section class="carte">
        <h1>{{ modeEdition() ? 'Modifier l’événement' : 'Créer un nouvel événement' }}</h1>
        <p class="sous-intro">
          Galas, conférences, séminaires, festivals, spectacles, concerts ou compétitions sportives — configurez votre affiche et vos catégories de places.
        </p>

        @if (erreur()) {
          <p class="banniere-erreur">{{ erreur() }}</p>
        }

        <form (ngSubmit)="enregistrer()" class="formulaire">
          <div class="deux-colonnes">
            <label>
              Titre de l’événement *
              <input
                type="text"
                name="titre"
                required
                maxlength="200"
                placeholder="Ex. Dîner de Gala TDSI, Forum Cybersécurité, Spectacle…"
                [(ngModel)]="titre"
              />
            </label>

            <label>
              Catégorie d’événement *
              <select name="typeEvenement" [(ngModel)]="typeEvenement" (ngModelChange)="surChangementType($event)">
                @for (t of typesDisponibles; track t.code) {
                  <option [value]="t.code">{{ t.icone }} {{ t.libelle }}</option>
                }
              </select>
            </label>
          </div>

          <div class="deux-colonnes">
            <label>
              Lieu / Salle *
              <input
                type="text"
                name="lieu"
                required
                maxlength="200"
                [(ngModel)]="lieu"
                placeholder="Ex. King Fahd Palace Dakar, UCAD, Dakar Arena…"
              />
            </label>

            <label>
              Date et heure de début *
              <input type="datetime-local" name="dateDebut" required [(ngModel)]="dateLocale" />
            </label>
          </div>

          <label>
            Description &amp; programme
            <textarea
              name="description"
              rows="3"
              maxlength="2000"
              placeholder="Décrivez le programme, les intervenants, le dress code ou les informations pratiques…"
              [(ngModel)]="description"
            ></textarea>
          </label>

          <!-- Sélection ou import de photo (affiche / intervenant / artiste / salle) -->
          <div class="bloc-visuel">
            <div class="entete-visuel">
              <span>Photo / Affiche de l’événement (ou de l’invité / artiste)</span>
              <small>Galerie intégrée ou import depuis votre ordinateur</small>
            </div>

            <div class="galerie-presets">
              @for (g of galerie; track g.url) {
                <button
                  type="button"
                  class="vignette-btn"
                  [class.active]="visuelActif() === g.url"
                  (click)="choisirVisuelGalerie(g.url)"
                >
                  <img [src]="g.url" [alt]="g.libelle" />
                  <span>{{ g.libelle }}</span>
                </button>
              }
            </div>

            <label class="zone-upload">
              <span>📷 Importer votre propre affiche ou photo depuis votre ordinateur (JPG, PNG, WebP)</span>
              <input type="file" accept="image/*" (change)="importerFichierImage($event)" />
            </label>
          </div>

          @if (!modeEdition()) {
            <div class="bloc-categories">
              <div class="entete-cat">
                <h2>Catégories de places / tables</h2>
                <button type="button" class="secondaire" (click)="ajouterCategorie()">
                  + Ajouter une catégorie
                </button>
              </div>

              <div class="entete-colonnes-cat">
                <span>Nom (Table VIP, Étudiant, Tribune…)</span>
                <span>Tarif (FCFA)</span>
                <span>Capacité</span>
                <span>Places / rang</span>
                <span></span>
              </div>

              @for (cat of categories; track $index; let i = $index) {
                <div class="ligne-cat">
                  <input
                    type="text"
                    [name]="'nom' + i"
                    required
                    placeholder="Nom (Table d'Honneur, Standard…)"
                    [(ngModel)]="cat.nom"
                  />
                  <input
                    type="number"
                    [name]="'prix' + i"
                    required
                    min="0"
                    placeholder="Prix FCFA"
                    [(ngModel)]="cat.prix"
                  />
                  <input
                    type="number"
                    [name]="'cap' + i"
                    required
                    min="1"
                    max="5000"
                    placeholder="Capacité"
                    [(ngModel)]="cat.capacite"
                  />
                  <input
                    type="number"
                    [name]="'rang' + i"
                    required
                    min="1"
                    max="50"
                    placeholder="Places/rang"
                    [(ngModel)]="cat.placesParRang"
                  />
                  @if (categories.length > 1) {
                    <button
                      type="button"
                      class="secondaire danger"
                      title="Supprimer cette catégorie"
                      (click)="retirerCategorie(i)"
                    >
                      ✕
                    </button>
                  }
                </div>
              }
            </div>
          }

          <div class="actions">
            <button type="submit" [disabled]="enCours()">
              {{
                enCours()
                  ? 'Enregistrement…'
                  : modeEdition()
                    ? 'Enregistrer les modifications'
                    : 'Créer le brouillon'
              }}
            </button>
            <a class="btn secondaire" routerLink="/organisateur">Annuler</a>
          </div>
        </form>
      </section>

      <!-- Aperçu temps réel côté Catalogue Client -->
      <aside class="apercu-colonne">
        <span class="apercu-titre">Aperçu en direct côté Catalogue</span>
        <article class="carte-apercu">
          <div class="apercu-photo">
            <img [src]="visuelActif()" alt="Aperçu visuel événement" />
            <div class="apercu-voile"></div>
            <span class="apercu-badge">
              {{ metaType(typeEvenement).icone }} {{ metaType(typeEvenement).libelle }}
            </span>
            <span class="apercu-statut">En vente</span>
          </div>
          <div class="apercu-corps">
            <h3>{{ titre.trim() || 'Titre de votre événement' }}</h3>
            <p class="apercu-lieu">📍 {{ lieu.trim() || 'Lieu de l’événement' }}</p>
            @if (description.trim()) {
              <p class="apercu-desc">{{ description }}</p>
            }
            <div class="apercu-pied">
              <div>
                <small>À partir de</small>
                <strong>{{ tarifMinApercu().toLocaleString('fr-FR') }} FCFA</strong>
              </div>
              <span class="faux-btn">Choisir ma place →</span>
            </div>
          </div>
        </article>
      </aside>
    </div>
  `,
  styles: `
    .fil-retour { margin: 0 0 14px; font-size: 13.5px; font-weight: 600; }
    .fil-retour a { text-decoration: none; }
    .fil-retour a:hover { text-decoration: underline; }

    .grille-edition {
      display: grid;
      grid-template-columns: 1fr 350px;
      gap: 20px;
      align-items: start;
    }
    @media (max-width: 960px) {
      .grille-edition { grid-template-columns: 1fr; }
    }

    h1 { margin: 0 0 6px; font-size: 1.45rem; }
    .sous-intro { margin: 0 0 18px; font-size: 13.5px; color: var(--texte-secondaire); }
    .banniere-erreur {
      padding: 10px 14px;
      border-radius: 10px;
      background: #fef2f2;
      border: 1px solid #fecaca;
      color: var(--rouge);
      font-size: 13.5px;
      font-weight: 600;
    }

    .formulaire { display: flex; flex-direction: column; gap: 15px; }
    .deux-colonnes {
      display: grid;
      grid-template-columns: 1.3fr 1fr;
      gap: 12px;
    }
    @media (max-width: 680px) {
      .deux-colonnes { grid-template-columns: 1fr; }
    }

    label {
      display: flex;
      flex-direction: column;
      gap: 5px;
      font-size: 13.5px;
      font-weight: 600;
    }
    input,
    textarea,
    select {
      padding: 9px 12px;
      border: 1px solid var(--bord);
      border-radius: 10px;
      font-size: 13.5px;
      font-family: inherit;
      background: #f8fafc;
      color: var(--texte);
    }
    input:focus,
    textarea:focus,
    select:focus {
      outline: none;
      border-color: var(--vert);
      background: #fff;
    }

    .bloc-visuel {
      padding: 14px;
      border-radius: 14px;
      background: #f8fafc;
      border: 1px solid var(--bord);
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .entete-visuel {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 6px;
    }
    .entete-visuel span { font-size: 13.5px; font-weight: 700; }
    .entete-visuel small { font-size: 12px; color: var(--texte-secondaire); }

    .galerie-presets {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(115px, 1fr));
      gap: 8px;
    }
    .vignette-btn {
      padding: 5px;
      border-radius: 10px;
      background: #fff;
      color: var(--texte);
      border: 2px solid var(--bord);
      display: flex;
      flex-direction: column;
      align-items: stretch;
      gap: 4px;
      text-align: left;
    }
    .vignette-btn:hover:not(:disabled) {
      background: #fff;
      border-color: var(--vert);
      transform: none;
    }
    .vignette-btn.active {
      border-color: var(--vert);
      box-shadow: 0 0 0 2px rgba(5, 150, 105, 0.2);
    }
    .vignette-btn img {
      width: 100%;
      height: 58px;
      object-fit: cover;
      border-radius: 6px;
    }
    .vignette-btn span {
      font-size: 11.5px;
      font-weight: 700;
      padding: 0 2px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .zone-upload {
      margin-top: 2px;
      padding: 11px 14px;
      border-radius: 10px;
      border: 1px dashed #94a3b8;
      background: #fff;
      cursor: pointer;
      text-align: center;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--texte-secondaire);
      transition: border-color 0.15s ease, color 0.15s ease;
    }
    .zone-upload:hover {
      border-color: var(--vert);
      color: var(--vert-fonce);
    }
    .zone-upload input[type='file'] {
      display: none;
    }

    .entete-cat {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 10px;
      flex-wrap: wrap;
      gap: 8px;
    }
    .entete-cat h2 { margin: 0; font-size: 1.05rem; }
    .entete-colonnes-cat {
      display: grid;
      grid-template-columns: 2fr 1fr 1fr 1fr 38px;
      gap: 8px;
      font-size: 11.5px;
      font-weight: 700;
      color: var(--texte-secondaire);
      margin-bottom: 5px;
      padding: 0 2px;
    }
    .ligne-cat {
      display: grid;
      grid-template-columns: 2fr 1fr 1fr 1fr auto;
      gap: 8px;
      margin-bottom: 8px;
    }
    @media (max-width: 700px) {
      .entete-colonnes-cat { display: none; }
      .ligne-cat { grid-template-columns: 1fr 1fr; }
    }
    .actions { display: flex; gap: 10px; margin-top: 6px; flex-wrap: wrap; }
    button.danger { color: var(--rouge); border-color: #fecaca; }
    a.btn { text-decoration: none; }

    .apercu-colonne {
      position: sticky;
      top: 84px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .apercu-titre {
      font-size: 11.5px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--texte-secondaire);
    }
    .carte-apercu {
      background: #fff;
      border: 1px solid var(--bord);
      border-radius: 18px;
      overflow: hidden;
      box-shadow: var(--ombre-carte);
    }
    .apercu-photo {
      position: relative;
      height: 185px;
      background: #0f172a;
    }
    .apercu-photo img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .apercu-voile {
      position: absolute;
      inset: 0;
      background: linear-gradient(180deg, rgba(15, 23, 42, 0.35), transparent 50%, rgba(15, 23, 42, 0.78));
    }
    .apercu-badge {
      position: absolute;
      top: 12px;
      left: 12px;
      padding: 4px 10px;
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.75);
      color: #fff;
      font-size: 11.5px;
      font-weight: 700;
    }
    .apercu-statut {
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
    .apercu-corps {
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .apercu-corps h3 {
      margin: 0;
      font-size: 1.05rem;
      line-height: 1.3;
    }
    .apercu-lieu {
      margin: 0;
      font-size: 12.5px;
      color: var(--texte-secondaire);
    }
    .apercu-desc {
      margin: 0;
      font-size: 12.5px;
      color: var(--texte-secondaire);
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .apercu-pied {
      margin-top: 6px;
      padding-top: 12px;
      border-top: 1px solid var(--bord);
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .apercu-pied small {
      display: block;
      font-size: 11px;
      color: var(--texte-secondaire);
    }
    .apercu-pied strong {
      font-size: 0.98rem;
      color: var(--vert-fonce);
    }
    .faux-btn {
      padding: 7px 12px;
      border-radius: 9px;
      background: var(--vert);
      color: #fff;
      font-size: 12px;
      font-weight: 700;
    }
  `,
})
export class EvenementFormComponent implements OnInit {
  /** Présent uniquement sur la route /organisateur/editer/:id */
  readonly id = input<string | undefined>(undefined);

  private readonly api = inject(ApiService);
  private readonly router = inject(Router);

  protected readonly typesDisponibles = TYPES_EVENEMENT;
  protected readonly galerie: readonly VisuelGalerie[] = [
    { libelle: 'Gala & Banquet', url: '/images/evenements/gala-tdsi.jpg', typeSuggere: 'GALA' },
    { libelle: 'Conférence & Tech', url: '/images/evenements/conference-tech.jpg', typeSuggere: 'CONFERENCE' },
    { libelle: 'Culture & Festival', url: '/images/evenements/festival-culture.jpg', typeSuggere: 'FESTIVAL' },
    { libelle: 'Concert & Scène', url: '/images/evenements/concert-dakar.jpg', typeSuggere: 'CONCERT' },
    { libelle: 'Stade & Sport', url: '/images/evenements/sport-diamniadio.jpg', typeSuggere: 'SPORT' },
  ];

  protected readonly modeEdition = signal(false);
  protected readonly enCours = signal(false);
  protected readonly erreur = signal<string | null>(null);

  protected titre = '';
  protected lieu = '';
  protected dateLocale = '';
  protected description = '';
  protected typeEvenement: TypeEvenement = 'GALA';
  protected imageUrl: string | null = '/images/evenements/gala-tdsi.jpg';
  private imagePersonnalisee = false;

  protected categories: CategorieCreation[] = [
    { nom: "Table d'Honneur / VIP", prix: 25000, capacite: 40, placesParRang: 10 },
    { nom: 'Standard / Participant', prix: 10000, capacite: 100, placesParRang: 20 },
  ];

  private tarifMinEdition = 10000;

  ngOnInit(): void {
    const evtId = this.id();
    if (!evtId) return;
    this.modeEdition.set(true);
    this.api.monEvenement(evtId).subscribe({
      next: (ev) => {
        this.titre = ev.titre;
        this.lieu = ev.lieu;
        this.description = ev.description ?? '';
        this.dateLocale = versDatetimeLocal(ev.dateDebut);
        this.typeEvenement = ev.typeEvenement ?? 'AUTRE';
        this.imageUrl = ev.imageUrl ?? metaTypeEvenement(this.typeEvenement).imageParDefaut;
        this.imagePersonnalisee = Boolean(ev.imageUrl && ev.imageUrl.startsWith('data:image/'));
        if (ev.categories.length > 0) {
          this.tarifMinEdition = Math.min(...ev.categories.map((c) => c.prix));
        }
      },
      error: (err: unknown) => this.erreur.set(messageErreur(err, 'Événement introuvable')),
    });
  }

  protected metaType(type: TypeEvenement) {
    return metaTypeEvenement(type);
  }

  protected visuelActif(): string {
    return visuelEvenement(this.imageUrl, this.typeEvenement);
  }

  protected tarifMinApercu(): number {
    if (this.modeEdition()) return this.tarifMinEdition;
    if (this.categories.length === 0) return 0;
    return Math.min(...this.categories.map((c) => Number(c.prix) || 0));
  }

  protected surChangementType(nouveauType: TypeEvenement): void {
    if (!this.imagePersonnalisee) {
      this.imageUrl = metaTypeEvenement(nouveauType).imageParDefaut;
    }
  }

  protected choisirVisuelGalerie(url: string): void {
    this.imageUrl = url;
    this.imagePersonnalisee = false;
  }

  /** Redimensionne l'image côté client (max 960px JPEG qualité 0.82) pour rester léger et 100 % conforme CSP data:. */
  protected importerFichierImage(event: Event): void {
    const inputEl = event.target as HTMLInputElement | null;
    const fichier = inputEl?.files?.[0];
    if (!fichier) return;
    if (!fichier.type.startsWith('image/')) {
      this.erreur.set('Veuillez sélectionner un fichier image valide (JPG, PNG ou WebP).');
      return;
    }

    const lecteur = new FileReader();
    lecteur.onload = () => {
      const resultat = lecteur.result;
      if (typeof resultat !== 'string') return;
      const img = new Image();
      img.onload = () => {
        const maxLargeur = 960;
        const ratio = img.width > maxLargeur ? maxLargeur / img.width : 1;
        const largeur = Math.max(1, Math.round(img.width * ratio));
        const hauteur = Math.max(1, Math.round(img.height * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = largeur;
        canvas.height = hauteur;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          this.imageUrl = resultat;
          this.imagePersonnalisee = true;
          return;
        }
        ctx.drawImage(img, 0, 0, largeur, hauteur);
        this.imageUrl = canvas.toDataURL('image/jpeg', 0.82);
        this.imagePersonnalisee = true;
        this.erreur.set(null);
      };
      img.src = resultat;
    };
    lecteur.readAsDataURL(fichier);
  }

  protected ajouterCategorie(): void {
    this.categories.push({ nom: '', prix: 10000, capacite: 50, placesParRang: 10 });
  }

  protected retirerCategorie(index: number): void {
    this.categories.splice(index, 1);
  }

  protected enregistrer(): void {
    if (!this.titre.trim() || !this.lieu.trim() || !this.dateLocale) {
      this.erreur.set('Veuillez renseigner tous les champs obligatoires.');
      return;
    }
    const dateIso = new Date(this.dateLocale).toISOString();
    this.enCours.set(true);
    this.erreur.set(null);

    const evtId = this.id();
    if (evtId) {
      this.api
        .modifierEvenement(evtId, {
          titre: this.titre,
          lieu: this.lieu,
          description: this.description || null,
          dateDebut: dateIso,
          typeEvenement: this.typeEvenement,
          imageUrl: this.visuelActif(),
        })
        .subscribe({
          next: () => this.router.navigate(['/organisateur']),
          error: (err: unknown) => {
            this.enCours.set(false);
            this.erreur.set(messageErreur(err));
          },
        });
    } else {
      this.api
        .creerEvenement({
          titre: this.titre,
          lieu: this.lieu,
          description: this.description || null,
          dateDebut: dateIso,
          typeEvenement: this.typeEvenement,
          imageUrl: this.visuelActif(),
          categories: this.categories,
        })
        .subscribe({
          next: () => this.router.navigate(['/organisateur']),
          error: (err: unknown) => {
            this.enCours.set(false);
            this.erreur.set(messageErreur(err));
          },
        });
    }
  }
}

function versDatetimeLocal(iso: string): string {
  const d = new Date(iso);
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}
