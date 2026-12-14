import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService, messageErreur } from '../../core/api/api.service';
import { NIVEAUX_SPONSOR, SponsorPublicVue } from '../../core/api/models';

@Component({
  selector: 'app-partenaires',
  imports: [RouterLink],
  template: `
    <section class="entete">
      <span class="surtitre">Partenaires</span>
      <h1>Ils rendent nos événements possibles</h1>
      <p>
        Entreprises, institutions et médias s’engagent à nos côtés pour offrir au public sénégalais
        une billetterie fiable, sécurisée et accessible à tous.
      </p>
      <div class="chiffres">
        <div><strong>{{ sponsors().length }}</strong><span>partenaires actifs</span></div>
        <div><strong>{{ groupes().length }}</strong><span>niveaux de partenariat</span></div>
      </div>
    </section>

    @if (erreur()) {
      <section class="carte erreur" role="alert">{{ erreur() }}</section>
    }

    @if (chargement()) {
      <section class="carte">Chargement des partenaires…</section>
    } @else if (sponsors().length === 0) {
      <section class="carte vide">
        <p>Nos partenaires seront bientôt annoncés.</p>
      </section>
    } @else {
      @for (g of groupes(); track g.code) {
        <section class="groupe" [attr.aria-labelledby]="'niveau-' + g.code">
          <div class="groupe-titre">
            <span class="puce" [class]="'puce niveau-' + g.code.toLowerCase()"></span>
            <h2 [id]="'niveau-' + g.code">{{ g.pluriel }}</h2>
          </div>
          <div class="grille" [class]="'grille taille-' + g.code.toLowerCase()">
            @for (s of g.sponsors; track s.id) {
              <article class="partenaire" [id]="s.id">
                <div class="logo">
                  @if (s.logoUrl) {
                    <img [src]="s.logoUrl" [alt]="'Logo ' + s.nom" loading="lazy" />
                  } @else {
                    <span class="monogramme">{{ initiales(s.nom) }}</span>
                  }
                </div>
                <div class="corps">
                  <h3>{{ s.nom }}</h3>
                  @if (s.description) {
                    <p>{{ s.description }}</p>
                  }
                  @if (s.siteWeb) {
                    <a class="lien" [href]="s.siteWeb" target="_blank" rel="noopener noreferrer">
                      Visiter le site <span aria-hidden="true">↗</span>
                    </a>
                  }
                </div>
              </article>
            }
          </div>
        </section>
      }
    }

    <section class="devenir">
      <div>
        <h2>Devenez partenaire</h2>
        <p>
          Associez votre marque aux concerts, galas, conférences et rencontres sportives du Sénégal,
          auprès d’un public qui achète ses billets en ligne.
        </p>
        <ul>
          <li>Votre logo dans le bandeau de la page d’accueil</li>
          <li>Une présentation de votre entreprise sur cette page</li>
          <li>Quatre niveaux d’engagement : Platine, Or, Argent et Partenaire officiel</li>
        </ul>
      </div>
      <div class="actions">
        <a class="btn" href="mailto:partenariats@billetterie.sn?subject=Devenir%20partenaire">
          Nous contacter
        </a>
        <a class="btn secondaire" routerLink="/">Voir les événements</a>
      </div>
    </section>
  `,
  styles: `
    .entete {
      position: relative;
      overflow: hidden;
      border-radius: 20px;
      padding: 40px 36px 34px;
      margin-bottom: 26px;
      color: #fff;
      background:
        radial-gradient(900px 300px at 100% 0%, rgba(16, 185, 129, 0.28), transparent 60%),
        linear-gradient(120deg, #0b1324 0%, #10213f 100%);
      box-shadow: 0 16px 36px -14px rgba(15, 23, 42, 0.45);
    }
    .surtitre {
      font-size: 12px;
      font-weight: 800;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: #6ee7b7;
    }
    .entete h1 {
      margin: 8px 0 10px;
      font-size: clamp(1.6rem, 3vw, 2.3rem);
      letter-spacing: -0.02em;
      line-height: 1.15;
    }
    .entete p { margin: 0; max-width: 640px; color: #cbd5e1; font-size: 15px; }
    .chiffres { display: flex; gap: 34px; margin-top: 24px; }
    .chiffres div { display: flex; flex-direction: column; }
    .chiffres strong { font-size: 1.8rem; font-weight: 800; line-height: 1.1; }
    .chiffres span { font-size: 12.5px; color: #94a3b8; }

    .groupe { margin-bottom: 30px; }
    .groupe-titre { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; }
    .groupe-titre h2 { margin: 0; font-size: 1.15rem; letter-spacing: -0.01em; }
    .puce { width: 12px; height: 12px; border-radius: 4px; }
    .niveau-platine { background: linear-gradient(135deg, #e2e8f0, #64748b); }
    .niveau-or { background: linear-gradient(135deg, #fde68a, #d97706); }
    .niveau-argent { background: linear-gradient(135deg, #f1f5f9, #94a3b8); }
    .niveau-partenaire { background: var(--vert); }

    .grille { display: grid; gap: 16px; }
    .taille-platine { grid-template-columns: repeat(auto-fill, minmax(420px, 1fr)); }
    .taille-or { grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); }
    .taille-argent, .taille-partenaire { grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); }
    @media (max-width: 560px) {
      .taille-platine, .taille-or { grid-template-columns: 1fr; }
    }

    .partenaire {
      background: var(--surface);
      border: 1px solid var(--bord);
      border-radius: 16px;
      box-shadow: var(--ombre-carte);
      overflow: hidden;
      display: flex;
      flex-direction: column;
      transition: transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease;
      scroll-margin-top: 90px;
    }
    .partenaire:hover { transform: translateY(-2px); border-color: #cbd5e1; box-shadow: 0 14px 30px -14px rgba(15, 23, 42, 0.25); }
    .partenaire:target { border-color: var(--vert); box-shadow: 0 0 0 3px rgba(5, 150, 105, 0.18); }
    .logo {
      display: flex;
      align-items: center;
      justify-content: center;
      background: #f8fafc;
      border-bottom: 1px solid var(--bord);
      padding: 22px;
      height: 120px;
    }
    .taille-platine .logo { height: 150px; }
    .logo img { max-height: 100%; max-width: 88%; object-fit: contain; }
    .monogramme {
      width: 64px; height: 64px; border-radius: 16px;
      display: inline-flex; align-items: center; justify-content: center;
      background: var(--vert-clair); color: var(--vert-fonce); font-weight: 800; font-size: 22px;
    }
    .corps { padding: 16px 18px 18px; display: flex; flex-direction: column; gap: 6px; flex: 1; }
    .corps h3 { margin: 0; font-size: 1rem; }
    .corps p { margin: 0; color: var(--texte-secondaire); font-size: 13.5px; flex: 1; }
    .lien { font-size: 13px; font-weight: 700; text-decoration: none; margin-top: 6px; }
    .lien:hover { text-decoration: underline; }

    .devenir {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 24px;
      flex-wrap: wrap;
      margin-top: 10px;
      padding: 28px 30px;
      border-radius: 18px;
      background: linear-gradient(120deg, #ecfdf5, #f0fdfa);
      border: 1px solid #a7f3d0;
    }
    .devenir h2 { margin: 0 0 6px; }
    .devenir p { margin: 0 0 10px; color: var(--texte-secondaire); max-width: 620px; }
    .devenir ul { margin: 0; padding-left: 18px; color: var(--texte); font-size: 14px; }
    .devenir li { margin: 3px 0; }
    .actions { display: flex; gap: 10px; flex-wrap: wrap; }
    .actions a { text-decoration: none; }
    .vide p { margin: 0; color: var(--texte-secondaire); }
  `,
})
export class PartenairesComponent implements OnInit {
  private readonly api = inject(ApiService);

  protected readonly sponsors = signal<SponsorPublicVue[]>([]);
  protected readonly chargement = signal(true);
  protected readonly erreur = signal<string | null>(null);

  protected readonly groupes = computed(() =>
    NIVEAUX_SPONSOR.map((n) => ({ ...n, sponsors: this.sponsors().filter((s) => s.niveau === n.code) })).filter(
      (g) => g.sponsors.length > 0,
    ),
  );

  ngOnInit(): void {
    this.api.sponsors().subscribe({
      next: (liste) => {
        this.sponsors.set(liste);
        this.chargement.set(false);
      },
      error: (err: unknown) => {
        this.erreur.set(messageErreur(err, 'Impossible de charger les partenaires'));
        this.chargement.set(false);
      },
    });
  }

  protected initiales(nom: string): string {
    return nom
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((m) => m[0]!.toUpperCase())
      .join('');
  }
}
