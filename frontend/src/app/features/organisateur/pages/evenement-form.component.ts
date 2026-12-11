import { Component, OnInit, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ApiService, messageErreur } from '../../../core/api/api.service';
import { CategorieCreation } from '../../../core/api/models';

@Component({
  selector: 'app-evenement-form',
  imports: [FormsModule, RouterLink],
  template: `
    <p><a routerLink="/organisateur">← Retour au tableau de bord</a></p>

    <section class="carte">
      <h1>{{ modeEdition() ? 'Modifier l’événement' : 'Nouvel événement' }}</h1>

      @if (erreur()) {
        <p class="erreur">{{ erreur() }}</p>
      }

      <form (ngSubmit)="enregistrer()" class="formulaire">
        <label>
          Titre *
          <input type="text" name="titre" required maxlength="200" [(ngModel)]="titre" />
        </label>

        <label>
          Lieu *
          <input type="text" name="lieu" required maxlength="200" [(ngModel)]="lieu" placeholder="Ex. Dakar Arena, Diamniadio" />
        </label>

        <label>
          Date et heure de début *
          <input type="datetime-local" name="dateDebut" required [(ngModel)]="dateLocale" />
        </label>

        <label>
          Description
          <textarea name="description" rows="3" maxlength="2000" [(ngModel)]="description"></textarea>
        </label>

        @if (!modeEdition()) {
          <div class="bloc-categories">
            <div class="entete-cat">
              <h2>Catégories de places</h2>
              <button type="button" class="secondaire" (click)="ajouterCategorie()">+ Ajouter une catégorie</button>
            </div>

            @for (cat of categories; track $index; let i = $index) {
              <div class="ligne-cat">
                <input type="text" [name]="'nom' + i" required placeholder="Nom (VIP, Tribune…)" [(ngModel)]="cat.nom" />
                <input type="number" [name]="'prix' + i" required min="0" placeholder="Prix FCFA" [(ngModel)]="cat.prix" />
                <input type="number" [name]="'cap' + i" required min="1" max="5000" placeholder="Capacité" [(ngModel)]="cat.capacite" />
                <input type="number" [name]="'rang' + i" required min="1" max="50" placeholder="Places/rang" [(ngModel)]="cat.placesParRang" />
                @if (categories.length > 1) {
                  <button type="button" class="secondaire danger" (click)="retirerCategorie(i)">✕</button>
                }
              </div>
            }
          </div>
        }

        <div class="actions">
          <button type="submit" [disabled]="enCours()">
            {{ enCours() ? 'Enregistrement…' : modeEdition() ? 'Enregistrer les modifications' : 'Créer le brouillon' }}
          </button>
          <a class="btn secondaire" routerLink="/organisateur">Annuler</a>
        </div>
      </form>
    </section>
  `,
  styles: `
    .formulaire { display: flex; flex-direction: column; gap: 14px; }
    label { display: flex; flex-direction: column; gap: 4px; font-size: 14px; font-weight: 600; }
    input, textarea {
      padding: 9px 12px; border: 1px solid var(--bord); border-radius: 6px; font-size: 14px; font-family: inherit;
    }
    .entete-cat { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
    .entete-cat h2 { margin: 0; font-size: 1.05rem; }
    .ligne-cat { display: grid; grid-template-columns: 2fr 1fr 1fr 1fr auto; gap: 8px; margin-bottom: 8px; }
    @media (max-width: 700px) { .ligne-cat { grid-template-columns: 1fr 1fr; } }
    .actions { display: flex; gap: 10px; margin-top: 8px; }
    button.danger { color: var(--rouge); border-color: var(--rouge); }
    a.btn { text-decoration: none; }
  `,
})
export class EvenementFormComponent implements OnInit {
  /** Présent uniquement sur la route /organisateur/editer/:id */
  readonly id = input<string | undefined>(undefined);

  private readonly api = inject(ApiService);
  private readonly router = inject(Router);

  protected readonly modeEdition = signal(false);
  protected readonly enCours = signal(false);
  protected readonly erreur = signal<string | null>(null);

  protected titre = '';
  protected lieu = '';
  protected dateLocale = '';
  protected description = '';
  protected categories: CategorieCreation[] = [
    { nom: 'VIP', prix: 25000, capacite: 40, placesParRang: 10 },
    { nom: 'Standard', prix: 5000, capacite: 100, placesParRang: 20 },
  ];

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
      },
      error: (err: unknown) => this.erreur.set(messageErreur(err, 'Événement introuvable')),
    });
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
