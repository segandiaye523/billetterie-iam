import { DatePipe } from '@angular/common';
import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Observable, of, switchMap } from 'rxjs';
import { ApiService, messageErreur } from '../../../core/api/api.service';
import {
  NIVEAUX_SPONSOR,
  NiveauSponsor,
  SponsorAdminVue,
  SponsorRequete,
  libelleNiveauSponsor,
} from '../../../core/api/models';
import { BandeauSponsorsComponent } from '../../../shared/bandeau-sponsors.component';

const TYPES_LOGO = ['image/png', 'image/jpeg', 'image/webp'];
const TAILLE_MAX_LOGO = 512 * 1024;

interface Formulaire {
  nom: string;
  niveau: NiveauSponsor;
  siteWeb: string;
  description: string;
  actif: boolean;
  dateDebut: string;
  dateFin: string;
}

type Etat = 'visible' | 'programme' | 'expire' | 'inactif';

/** Gestion des sponsors (onglet de l'administration). Chaque action est tracée dans le journal d'audit. */
@Component({
  selector: 'app-admin-sponsors',
  imports: [FormsModule, DatePipe, BandeauSponsorsComponent],
  template: `
    <section class="grille-kpi" aria-label="Résumé des sponsors">
      <div class="carte kpi">
        <span class="kpi-label">Sponsors</span>
        <strong class="kpi-valeur">{{ sponsors().length }}</strong>
        <span class="kpi-sous">Enregistrés au total</span>
      </div>
      <div class="carte kpi kpi-ok">
        <span class="kpi-label">Visibles sur le site</span>
        <strong class="kpi-valeur">{{ visibles().length }}</strong>
        <span class="kpi-sous">Actifs et dans leur période</span>
      </div>
      <div class="carte kpi">
        <span class="kpi-label">Programmés</span>
        <strong class="kpi-valeur">{{ compter('programme') }}</strong>
        <span class="kpi-sous">Partenariat pas encore commencé</span>
      </div>
      <div class="carte kpi">
        <span class="kpi-label">Masqués</span>
        <strong class="kpi-valeur">{{ compter('inactif') + compter('expire') }}</strong>
        <span class="kpi-sous">Désactivés ou expirés</span>
      </div>
    </section>

    @if (erreur()) {
      <section class="carte alerte" role="alert">⚠️ {{ erreur() }}</section>
    }
    @if (confirmation()) {
      <section class="carte succes" role="status">✅ {{ confirmation() }}</section>
    }

    <section class="carte apercu">
      <div class="entete-bloc">
        <div>
          <h2>Aperçu du bandeau de la page d’accueil</h2>
          <p>Ce que voient les visiteurs en ce moment ({{ visibles().length }} logo(s)). Survolez pour mettre en pause.</p>
        </div>
        <a class="btn secondaire" href="/partenaires" target="_blank" rel="noopener">Voir la page Partenaires ↗</a>
      </div>
      @if (visibles().length > 0) {
        <app-bandeau-sponsors [sponsors]="visibles()" />
      } @else {
        <p class="vide">Aucun sponsor visible : le bandeau est masqué sur la page d’accueil.</p>
      }
    </section>

    @if (formOuvert()) {
      <section class="carte formulaire" aria-labelledby="titre-form">
        <div class="entete-bloc">
          <h2 id="titre-form">{{ edition() ? 'Modifier « ' + edition()!.nom + ' »' : 'Nouveau sponsor' }}</h2>
          <button type="button" class="secondaire" (click)="fermer()">Fermer</button>
        </div>

        <form (ngSubmit)="enregistrer()" class="grille-form">
          <div class="colonne">
            <label>
              <span>Nom du sponsor *</span>
              <input name="nom" required maxlength="120" [(ngModel)]="f.nom" placeholder="Ex. Sahel Cloud" />
            </label>

            <div class="deux">
              <label>
                <span>Niveau de partenariat *</span>
                <select name="niveau" [(ngModel)]="f.niveau">
                  @for (n of niveaux; track n.code) {
                    <option [value]="n.code">{{ n.libelle }}</option>
                  }
                </select>
              </label>
              <label>
                <span>Site web</span>
                <input name="siteWeb" type="url" maxlength="300" [(ngModel)]="f.siteWeb" placeholder="https://…" />
              </label>
            </div>

            <label>
              <span>Présentation <small>({{ f.description.length }}/300)</small></span>
              <textarea name="description" rows="3" maxlength="300" [(ngModel)]="f.description"
                placeholder="Une phrase affichée sur la page Partenaires"></textarea>
            </label>

            <div class="deux">
              <label>
                <span>Début du partenariat</span>
                <input name="dateDebut" type="date" [(ngModel)]="f.dateDebut" />
              </label>
              <label>
                <span>Fin du partenariat</span>
                <input name="dateFin" type="date" [(ngModel)]="f.dateFin" [min]="f.dateDebut" />
              </label>
            </div>

            <label class="interrupteur">
              <input type="checkbox" name="actif" [(ngModel)]="f.actif" />
              <span>Afficher ce sponsor sur le site</span>
            </label>
          </div>

          <div class="colonne zone-logo">
            <span class="etiquette">Logo</span>
            <div class="cadre-logo" [class.vide-logo]="!apercuLogo()">
              @if (apercuLogo()) {
                <img [src]="apercuLogo()" alt="Aperçu du logo" />
              } @else {
                <span>Aucun logo</span>
              }
            </div>
            <div class="boutons-logo">
              <label class="btn secondaire choisir">
                {{ apercuLogo() ? 'Remplacer…' : 'Choisir un fichier…' }}
                <input type="file" accept="image/png,image/jpeg,image/webp" hidden (change)="choisirLogo($event)" />
              </label>
              @if (edition()?.logoUrl || fichier()) {
                <button type="button" class="secondaire danger" (click)="retirerLogo()">Retirer</button>
              }
            </div>
            <p class="aide">PNG, JPEG ou WebP · 512 Ko max · fond transparent conseillé, format horizontal.</p>
          </div>

          <div class="actions-form">
            <button type="submit" [disabled]="enCours() || !f.nom.trim()">
              {{ enCours() ? 'Enregistrement…' : edition() ? 'Enregistrer les modifications' : 'Ajouter le sponsor' }}
            </button>
            <button type="button" class="secondaire" (click)="fermer()" [disabled]="enCours()">Annuler</button>
          </div>
        </form>
      </section>
    }

    <section class="carte liste">
      <div class="entete-bloc">
        <div>
          <h2>Sponsors ({{ sponsors().length }})</h2>
          <p>Classés par niveau puis par ordre d’affichage. Les flèches changent l’ordre au sein d’un niveau.</p>
        </div>
        @if (!formOuvert()) {
          <button type="button" (click)="nouveau()">+ Ajouter un sponsor</button>
        }
      </div>

      @if (chargement() && sponsors().length === 0) {
        <p class="vide">Chargement des sponsors…</p>
      } @else if (sponsors().length === 0) {
        <p class="vide">Aucun sponsor pour le moment. Ajoutez votre premier partenaire.</p>
      } @else {
        <div class="table-scroll">
          <table>
            <thead>
              <tr>
                <th class="col-ordre">Ordre</th>
                <th>Sponsor</th>
                <th>Niveau</th>
                <th>Période</th>
                <th>Statut</th>
                <th class="col-actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              @for (s of sponsors(); track s.id; let i = $index) {
                <tr [class.attenue]="etat(s) !== 'visible'">
                  <td class="col-ordre">
                    <div class="fleches">
                      <button type="button" class="fleche" title="Monter" [disabled]="!peutMonter(i) || enCours()"
                        (click)="deplacer(i, -1)" [attr.aria-label]="'Monter ' + s.nom">▲</button>
                      <button type="button" class="fleche" title="Descendre" [disabled]="!peutDescendre(i) || enCours()"
                        (click)="deplacer(i, 1)" [attr.aria-label]="'Descendre ' + s.nom">▼</button>
                    </div>
                  </td>
                  <td>
                    <div class="cellule-sponsor">
                      <div class="vignette">
                        @if (s.logoUrl) { <img [src]="s.logoUrl" [alt]="s.nom" /> } @else { <span>—</span> }
                      </div>
                      <div>
                        <strong>{{ s.nom }}</strong>
                        @if (s.siteWeb) {
                          <a [href]="s.siteWeb" target="_blank" rel="noopener noreferrer">{{ domaine(s.siteWeb) }}</a>
                        } @else {
                          <span class="discret">Pas de site web</span>
                        }
                      </div>
                    </div>
                  </td>
                  <td><span class="niveau" [class]="'niveau n-' + s.niveau.toLowerCase()">{{ libelleNiveau(s.niveau) }}</span></td>
                  <td class="periode">
                    @if (s.dateDebut || s.dateFin) {
                      {{ s.dateDebut ? (s.dateDebut | date: 'dd/MM/yyyy') : '…' }} → {{ s.dateFin ? (s.dateFin | date: 'dd/MM/yyyy') : '…' }}
                    } @else {
                      <span class="discret">Sans limite</span>
                    }
                  </td>
                  <td><span class="etat" [class]="'etat e-' + etat(s)">{{ libelleEtat(etat(s)) }}</span></td>
                  <td class="col-actions">
                    @if (suppressionId() === s.id) {
                      <div class="confirmer">
                        <span>Supprimer définitivement ?</span>
                        <button type="button" class="danger-plein" [disabled]="enCours()" (click)="supprimer(s)">Oui, supprimer</button>
                        <button type="button" class="secondaire" (click)="suppressionId.set(null)">Non</button>
                      </div>
                    } @else {
                      <div class="boutons">
                        <button type="button" class="secondaire" (click)="editer(s)">Modifier</button>
                        <button type="button" class="secondaire" [disabled]="enCours()" (click)="basculer(s)">
                          {{ s.actif ? 'Masquer' : 'Afficher' }}
                        </button>
                        <button type="button" class="secondaire danger" (click)="suppressionId.set(s.id)">Supprimer</button>
                      </div>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>
  `,
  styles: `
    .grille-kpi { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px; margin-bottom: 18px; }
    .kpi { margin: 0; display: flex; flex-direction: column; gap: 2px; padding: 16px 18px; }
    .kpi-label { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: var(--texte-secondaire); }
    .kpi-valeur { font-size: 1.7rem; font-weight: 800; line-height: 1.2; }
    .kpi-sous { font-size: 12px; color: var(--texte-secondaire); }
    .kpi-ok .kpi-valeur { color: var(--vert-fonce); }
    .alerte { border-color: #fecaca; background: #fff5f5; color: var(--rouge); font-weight: 600; }
    .succes { border-color: #a7f3d0; background: #ecfdf5; color: var(--vert-fonce); font-weight: 600; }

    .entete-bloc { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; margin-bottom: 14px; }
    .entete-bloc h2 { margin: 0 0 4px; font-size: 1.1rem; }
    .entete-bloc p { margin: 0; color: var(--texte-secondaire); font-size: 13px; }
    .entete-bloc a { text-decoration: none; }
    .apercu app-bandeau-sponsors { padding: 8px 0; border-top: 1px dashed var(--bord); border-bottom: 1px dashed var(--bord); }
    .vide { margin: 0; color: var(--texte-secondaire); font-size: 14px; }

    .grille-form { display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: 22px; }
    @media (max-width: 860px) { .grille-form { grid-template-columns: 1fr; } }
    .colonne { display: flex; flex-direction: column; gap: 12px; }
    .deux { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    label { display: flex; flex-direction: column; gap: 5px; font-size: 13px; font-weight: 600; }
    label small { font-weight: 500; color: var(--texte-secondaire); }
    input, select, textarea {
      font: inherit; font-weight: 400; padding: 9px 11px; border: 1px solid var(--bord); border-radius: 9px; background: #fff;
    }
    input:focus, select:focus, textarea:focus { outline: 2px solid rgba(5, 150, 105, 0.35); border-color: var(--vert); }
    textarea { resize: vertical; }
    .interrupteur { flex-direction: row; align-items: center; gap: 9px; }
    .interrupteur input { width: 18px; height: 18px; accent-color: var(--vert); }
    .etiquette { font-size: 13px; font-weight: 600; }
    .cadre-logo {
      height: 140px; border: 1px solid var(--bord); border-radius: 12px; display: flex; align-items: center; justify-content: center;
      padding: 16px; background: repeating-conic-gradient(#f8fafc 0 25%, #fff 0 50%) 0 0 / 18px 18px;
    }
    .cadre-logo img { max-width: 100%; max-height: 100%; object-fit: contain; }
    .vide-logo { border-style: dashed; color: var(--texte-secondaire); font-size: 13px; }
    .boutons-logo { display: flex; gap: 8px; flex-wrap: wrap; }
    .choisir { flex-direction: row; font-weight: 600; cursor: pointer; }
    .aide { margin: 0; font-size: 12px; color: var(--texte-secondaire); }
    .actions-form { grid-column: 1 / -1; display: flex; gap: 10px; border-top: 1px solid var(--bord); padding-top: 14px; }

    .table-scroll { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
    th { text-align: left; font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--texte-secondaire); padding: 8px 10px; border-bottom: 1px solid var(--bord); }
    td { padding: 10px; border-bottom: 1px solid #eef2f6; vertical-align: middle; }
    tr.attenue td:not(.col-actions):not(.col-ordre) { opacity: 0.6; }
    .col-ordre { width: 56px; }
    .fleches { display: flex; flex-direction: column; gap: 2px; }
    .fleche { padding: 1px 8px; font-size: 10px; background: #fff; color: var(--texte-secondaire); border: 1px solid var(--bord); border-radius: 6px; }
    .fleche:hover:not(:disabled) { background: var(--vert-clair); color: var(--vert-fonce); transform: none; }
    .cellule-sponsor { display: flex; align-items: center; gap: 12px; }
    .cellule-sponsor > div:last-child { display: flex; flex-direction: column; }
    .cellule-sponsor a { font-size: 12.5px; text-decoration: none; }
    .vignette { width: 110px; height: 44px; border: 1px solid var(--bord); border-radius: 8px; display: flex; align-items: center; justify-content: center; padding: 5px 8px; background: #fff; flex-shrink: 0; }
    .vignette img { max-width: 100%; max-height: 100%; object-fit: contain; }
    .discret { font-size: 12.5px; color: var(--texte-secondaire); }
    .periode { white-space: nowrap; }
    .niveau, .etat { display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; white-space: nowrap; }
    .n-platine { background: #e2e8f0; color: #334155; }
    .n-or { background: #fef3c7; color: #92400e; }
    .n-argent { background: #f1f5f9; color: #475569; border: 1px solid #cbd5e1; }
    .n-partenaire { background: var(--vert-clair); color: var(--vert-fonce); }
    .e-visible { background: #dcfce7; color: #166534; }
    .e-programme { background: #e0f2fe; color: #075985; }
    .e-expire { background: #fee2e2; color: #991b1b; }
    .e-inactif { background: #f1f5f9; color: #64748b; }
    .col-actions { width: 1%; white-space: nowrap; }
    .boutons, .confirmer { display: flex; gap: 6px; align-items: center; }
    .boutons button, .confirmer button { padding: 6px 11px; font-size: 12.5px; }
    .confirmer span { font-size: 12.5px; font-weight: 600; color: var(--rouge); }
    button.danger { color: var(--rouge); }
    button.danger:hover:not(:disabled) { border-color: var(--rouge); background: #fff5f5; color: var(--rouge); }
    .danger-plein { background: var(--rouge); }
    .danger-plein:hover:not(:disabled) { background: #b91c1c; }
  `,
})
export class AdminSponsorsComponent implements OnInit, OnDestroy {
  private readonly api = inject(ApiService);

  protected readonly niveaux = NIVEAUX_SPONSOR;
  protected readonly sponsors = signal<SponsorAdminVue[]>([]);
  protected readonly chargement = signal(true);
  protected readonly enCours = signal(false);
  protected readonly erreur = signal<string | null>(null);
  protected readonly confirmation = signal<string | null>(null);
  protected readonly formOuvert = signal(false);
  protected readonly edition = signal<SponsorAdminVue | null>(null);
  protected readonly suppressionId = signal<string | null>(null);
  protected readonly fichier = signal<File | null>(null);
  protected readonly apercuLogo = signal<string | null>(null);
  private retirerLogoDemande = false;
  private urlObjet: string | null = null;

  protected f: Formulaire = this.formulaireVide();

  protected readonly visibles = computed(() => this.sponsors().filter((s) => s.visibleAujourdhui));

  ngOnInit(): void {
    this.charger();
  }

  ngOnDestroy(): void {
    this.libererApercu();
  }

  protected charger(): void {
    this.chargement.set(true);
    this.api.sponsorsAdmin().subscribe({
      next: (l) => {
        this.sponsors.set(l);
        this.chargement.set(false);
      },
      error: (e: unknown) => {
        this.erreur.set(messageErreur(e, 'Impossible de charger les sponsors'));
        this.chargement.set(false);
      },
    });
  }

  protected nouveau(): void {
    this.reinitialiserMessages();
    this.edition.set(null);
    this.f = this.formulaireVide();
    this.definirFichier(null, null);
    this.formOuvert.set(true);
  }

  protected editer(s: SponsorAdminVue): void {
    this.reinitialiserMessages();
    this.edition.set(s);
    this.f = {
      nom: s.nom,
      niveau: s.niveau,
      siteWeb: s.siteWeb ?? '',
      description: s.description ?? '',
      actif: s.actif,
      dateDebut: s.dateDebut ?? '',
      dateFin: s.dateFin ?? '',
    };
    this.definirFichier(null, s.logoUrl);
    this.formOuvert.set(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  protected fermer(): void {
    this.formOuvert.set(false);
    this.edition.set(null);
    this.definirFichier(null, null);
  }

  protected choisirLogo(ev: Event): void {
    const champ = ev.target as HTMLInputElement;
    const fichier = champ.files?.[0] ?? null;
    champ.value = '';
    if (!fichier) return;
    if (!TYPES_LOGO.includes(fichier.type)) {
      this.erreur.set('Format non accepté : choisissez un logo PNG, JPEG ou WebP.');
      return;
    }
    if (fichier.size > TAILLE_MAX_LOGO) {
      this.erreur.set('Logo trop volumineux : 512 Ko maximum.');
      return;
    }
    this.erreur.set(null);
    this.definirFichier(fichier, URL.createObjectURL(fichier));
  }

  protected retirerLogo(): void {
    this.definirFichier(null, null);
    this.retirerLogoDemande = Boolean(this.edition()?.logoUrl);
  }

  protected enregistrer(): void {
    if (this.enCours() || !this.f.nom.trim()) return;
    const siteWeb = this.f.siteWeb.trim();
    if (siteWeb && !/^https:\/\/\S+$/.test(siteWeb)) {
      this.erreur.set('Le site web doit commencer par https://');
      return;
    }
    if (this.f.dateDebut && this.f.dateFin && this.f.dateFin < this.f.dateDebut) {
      this.erreur.set('La date de fin doit être postérieure à la date de début.');
      return;
    }
    const cible = this.edition();
    const requete: SponsorRequete = {
      nom: this.f.nom.trim(),
      niveau: this.f.niveau,
      siteWeb: siteWeb || null,
      description: this.f.description.trim() || null,
      actif: this.f.actif,
      dateDebut: this.f.dateDebut || null,
      dateFin: this.f.dateFin || null,
      ordre: cible ? cible.ordre : null,
    };
    const fichier = this.fichier();
    const retirer = this.retirerLogoDemande;
    this.enCours.set(true);
    this.reinitialiserMessages();
    const sauvegarde$ = cible ? this.api.modifierSponsor(cible.id, requete) : this.api.creerSponsor(requete);
    sauvegarde$
      .pipe(
        switchMap((s): Observable<SponsorAdminVue> => {
          if (fichier) return this.api.importerLogoSponsor(s.id, fichier);
          if (retirer) return this.api.retirerLogoSponsor(s.id);
          return of(s);
        }),
      )
      .subscribe({
        next: (s) => {
          this.enCours.set(false);
          this.confirmation.set(cible ? `« ${s.nom} » a été mis à jour.` : `« ${s.nom} » a été ajouté.`);
          this.fermer();
          this.charger();
        },
        error: (e: unknown) => {
          this.enCours.set(false);
          this.erreur.set(messageErreur(e, 'Enregistrement impossible'));
          this.charger();
        },
      });
  }

  protected basculer(s: SponsorAdminVue): void {
    this.reinitialiserMessages();
    this.enCours.set(true);
    this.api
      .modifierSponsor(s.id, {
        nom: s.nom,
        niveau: s.niveau,
        siteWeb: s.siteWeb,
        description: s.description,
        actif: !s.actif,
        dateDebut: s.dateDebut,
        dateFin: s.dateFin,
        ordre: s.ordre,
      })
      .subscribe({
        next: (maj) => {
          this.enCours.set(false);
          this.confirmation.set(maj.actif ? `« ${maj.nom} » est de nouveau affiché.` : `« ${maj.nom} » est masqué du site.`);
          this.charger();
        },
        error: (e: unknown) => {
          this.enCours.set(false);
          this.erreur.set(messageErreur(e, 'Modification impossible'));
        },
      });
  }

  protected supprimer(s: SponsorAdminVue): void {
    this.enCours.set(true);
    this.reinitialiserMessages();
    this.api.supprimerSponsor(s.id).subscribe({
      next: () => {
        this.enCours.set(false);
        this.suppressionId.set(null);
        this.confirmation.set(`« ${s.nom} » a été supprimé.`);
        this.charger();
      },
      error: (e: unknown) => {
        this.enCours.set(false);
        this.erreur.set(messageErreur(e, 'Suppression impossible'));
      },
    });
  }

  protected peutMonter(i: number): boolean {
    const l = this.sponsors();
    return i > 0 && l[i - 1].niveau === l[i].niveau;
  }

  protected peutDescendre(i: number): boolean {
    const l = this.sponsors();
    return i < l.length - 1 && l[i + 1].niveau === l[i].niveau;
  }

  protected deplacer(i: number, sens: -1 | 1): void {
    const l = [...this.sponsors()];
    const j = i + sens;
    [l[i], l[j]] = [l[j], l[i]];
    this.sponsors.set(l);
    this.enCours.set(true);
    this.api.ordonnerSponsors(l.map((s) => s.id)).subscribe({
      next: (maj) => {
        this.sponsors.set(maj);
        this.enCours.set(false);
      },
      error: (e: unknown) => {
        this.enCours.set(false);
        this.erreur.set(messageErreur(e, 'Réorganisation impossible'));
        this.charger();
      },
    });
  }

  protected compter(e: Etat): number {
    return this.sponsors().filter((s) => this.etat(s) === e).length;
  }

  protected etat(s: SponsorAdminVue): Etat {
    if (!s.actif) return 'inactif';
    if (s.visibleAujourdhui) return 'visible';
    const aujourdhui = new Date().toISOString().slice(0, 10);
    return s.dateDebut && s.dateDebut > aujourdhui ? 'programme' : 'expire';
  }

  protected libelleEtat(e: Etat): string {
    return { visible: 'Visible', programme: 'Programmé', expire: 'Expiré', inactif: 'Masqué' }[e];
  }

  protected libelleNiveau(n: NiveauSponsor): string {
    return libelleNiveauSponsor(n);
  }

  protected domaine(url: string): string {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return url;
    }
  }

  private formulaireVide(): Formulaire {
    return { nom: '', niveau: 'PARTENAIRE', siteWeb: '', description: '', actif: true, dateDebut: '', dateFin: '' };
  }

  private definirFichier(fichier: File | null, apercu: string | null): void {
    this.libererApercu();
    this.fichier.set(fichier);
    this.apercuLogo.set(apercu);
    if (fichier && apercu) this.urlObjet = apercu;
    this.retirerLogoDemande = false;
  }

  private libererApercu(): void {
    if (this.urlObjet) {
      URL.revokeObjectURL(this.urlObjet);
      this.urlObjet = null;
    }
  }

  private reinitialiserMessages(): void {
    this.erreur.set(null);
    this.confirmation.set(null);
  }
}
