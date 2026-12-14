import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SponsorPublicVue } from '../core/api/models';

/**
 * Bandeau de logos qui défile en continu (CSS pur, compatible CSP).
 * Pause au survol / au clavier ; immobile si l'utilisateur a demandé moins d'animations.
 */
@Component({
  selector: 'app-bandeau-sponsors',
  imports: [RouterLink],
  template: `
    @if (sponsors().length > 0) {
      <div class="bandeau" [style.--duree]="duree()">
        <div class="piste">
          @for (tour of tours(); track tour) {
            <ul class="serie" [attr.aria-hidden]="tour > 0 ? 'true' : null">
              @for (s of sponsors(); track s.id) {
                <li>
                  @if (s.siteWeb) {
                    <a [href]="s.siteWeb" target="_blank" rel="noopener noreferrer"
                       [attr.tabindex]="tour > 0 ? -1 : null" [title]="s.nom + ' — site officiel'">
                      @if (s.logoUrl) { <img [src]="s.logoUrl" [alt]="s.nom" loading="lazy" /> }
                      @else { <span class="nom-texte">{{ s.nom }}</span> }
                    </a>
                  } @else {
                    <a routerLink="/partenaires" [fragment]="s.id"
                       [attr.tabindex]="tour > 0 ? -1 : null" [title]="s.nom">
                      @if (s.logoUrl) { <img [src]="s.logoUrl" [alt]="s.nom" loading="lazy" /> }
                      @else { <span class="nom-texte">{{ s.nom }}</span> }
                    </a>
                  }
                </li>
              }
            </ul>
          }
        </div>
      </div>
    }
  `,
  styles: `
    :host { display: block; }
    .bandeau {
      overflow: hidden;
      -webkit-mask-image: linear-gradient(90deg, transparent, #000 7%, #000 93%, transparent);
      mask-image: linear-gradient(90deg, transparent, #000 7%, #000 93%, transparent);
    }
    .piste {
      display: flex;
      width: max-content;
      animation: defiler var(--duree, 40s) linear infinite;
    }
    .bandeau:hover .piste,
    .bandeau:focus-within .piste { animation-play-state: paused; }
    .serie {
      display: flex;
      align-items: center;
      gap: 56px;
      padding: 0 28px;
      margin: 0;
      list-style: none;
    }
    li { flex-shrink: 0; }
    a {
      display: flex;
      align-items: center;
      height: var(--hauteur-logo, 46px);
      border-radius: 8px;
      text-decoration: none;
      opacity: 0.82;
      filter: saturate(0.85);
      transition: opacity 0.2s ease, filter 0.2s ease, transform 0.2s ease;
    }
    a:hover, a:focus-visible { opacity: 1; filter: none; transform: translateY(-1px); }
    a:focus-visible { outline: 2px solid var(--vert); outline-offset: 6px; }
    img { height: 100%; width: auto; display: block; }
    .nom-texte { font-weight: 800; font-size: 18px; color: var(--texte); white-space: nowrap; }
    @keyframes defiler {
      from { transform: translateX(0); }
      to { transform: translateX(-50%); }
    }
    @media (prefers-reduced-motion: reduce) {
      .bandeau { -webkit-mask-image: none; mask-image: none; overflow-x: auto; }
      .piste { animation: none; }
      .serie[aria-hidden] { display: none; }
    }
  `,
})
export class BandeauSponsorsComponent {
  readonly sponsors = input.required<SponsorPublicVue[]>();
  /** Deux séries identiques : la seconde prend le relais pour une boucle sans à-coup. */
  protected readonly tours = computed(() => [0, 1]);
  /** Vitesse constante quel que soit le nombre de logos (~4,5 s par logo). */
  protected readonly duree = computed(() => `${Math.max(18, this.sponsors().length * 4.5)}s`);
}
