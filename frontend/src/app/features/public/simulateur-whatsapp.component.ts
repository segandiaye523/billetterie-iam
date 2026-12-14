import { DatePipe } from '@angular/common';
import { Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { ApiService, messageErreur } from '../../core/api/api.service';
import { MessageWhatsAppVue } from '../../core/api/models';

interface Segment {
  texte: string;
  gras?: boolean;
  lien?: string;
}

/**
 * Démo uniquement : boîte de réception WhatsApp simulée (équivalent de Mailpit pour l'e-mail).
 * En production, les messages partent par l'API WhatsApp Business et cette page est désactivée.
 */
@Component({
  selector: 'app-simulateur-whatsapp',
  imports: [FormsModule, DatePipe],
  template: `
    <section class="carte bandeau-demo">
      <strong>Mode démonstration</strong>
      <span>Les messages WhatsApp ne partent pas réellement : ils arrivent dans ce simulateur.</span>
    </section>

    <div class="scene">
      <form class="carte recherche" (ngSubmit)="ouvrir()">
        <h1>Simulateur WhatsApp</h1>
        <p>Saisissez le numéro indiqué lors de l’achat pour voir les messages reçus.</p>
        <label>
          <span>Numéro WhatsApp</span>
          <input name="numero" type="tel" placeholder="77 123 45 67" [(ngModel)]="saisie" />
        </label>
        <button type="submit" [disabled]="!saisie.trim()">Ouvrir la conversation</button>
        @if (erreur()) {
          <p class="erreur" role="alert">{{ erreur() }}</p>
        }
      </form>

      <div class="telephone" aria-label="Aperçu du téléphone">
        <div class="ecran">
          <header class="barre">
            <span class="avatar" aria-hidden="true">★</span>
            <div>
              <strong>Billetterie Sénégal</strong>
              <small>{{ numero() ? 'Compte professionnel · ' + numero() : 'Compte professionnel' }}</small>
            </div>
          </header>
          <div class="fil">
            @if (!numero()) {
              <p class="vide">Aucune conversation ouverte.</p>
            } @else {
              @for (m of messages(); track m.id) {
                <div class="bulle">
                  <p>
                    @for (s of decouper(m.contenu); track $index) {
                      @if (s.lien) {
                        <a [href]="s.lien" target="_blank" rel="noopener">{{ s.texte }}</a>
                      } @else if (s.gras) {
                        <strong>{{ s.texte }}</strong>
                      } @else {
                        {{ s.texte }}
                      }
                    }
                  </p>
                  <span class="heure">{{ m.envoyeLe | date: 'HH:mm' }} ✓✓</span>
                </div>
              } @empty {
                <p class="vide">Aucun message pour ce numéro (actualisation automatique).</p>
              }
            }
          </div>
        </div>
      </div>
    </div>
  `,
  styles: `
    .bandeau-demo { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; background: #fffbeb; border-color: #fde68a; color: #92400e; font-size: 13.5px; }
    .scene { display: grid; grid-template-columns: minmax(0, 1fr) 380px; gap: 24px; align-items: start; }
    @media (max-width: 860px) { .scene { grid-template-columns: 1fr; justify-items: center; } }
    .recherche { display: flex; flex-direction: column; gap: 12px; margin: 0; width: 100%; }
    .recherche h1 { margin: 0; font-size: 1.4rem; }
    .recherche p { margin: 0; color: var(--texte-secondaire); }
    label { display: flex; flex-direction: column; gap: 6px; font-weight: 600; font-size: 13.5px; }
    input { font: inherit; font-weight: 400; padding: 11px 12px; border: 1px solid var(--bord); border-radius: 10px; }
    .erreur { color: var(--rouge) !important; font-weight: 600; }

    .telephone { width: 360px; max-width: 100%; padding: 12px; border-radius: 42px; background: #0f172a; box-shadow: 0 24px 50px rgba(15, 23, 42, 0.28); }
    .ecran { height: 640px; border-radius: 32px; overflow: hidden; display: flex; flex-direction: column; background: #efeae2; }
    .barre { display: flex; align-items: center; gap: 10px; padding: 26px 14px 12px; background: #075e54; color: #fff; }
    .barre small { display: block; opacity: 0.8; font-size: 11.5px; }
    .avatar { width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center; background: #059669; font-weight: 800; }
    .fil {
      flex: 1; overflow-y: auto; padding: 14px 10px; display: flex; flex-direction: column; gap: 10px;
      background-image: radial-gradient(rgba(0, 0, 0, 0.035) 1px, transparent 1px); background-size: 14px 14px;
    }
    .vide { margin: auto; text-align: center; color: #667781; font-size: 13px; background: #fff; padding: 8px 12px; border-radius: 8px; }
    .bulle {
      align-self: flex-start; max-width: 88%; background: #fff; border-radius: 0 10px 10px 10px;
      padding: 8px 10px 6px; box-shadow: 0 1px 1px rgba(0, 0, 0, 0.08); font-size: 13.5px; color: #111b21;
    }
    .bulle p { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.4; }
    .bulle a { color: #027eb5; }
    .heure { display: block; text-align: right; font-size: 11px; color: #667781; margin-top: 2px; }
  `,
})
export class SimulateurWhatsAppComponent implements OnInit, OnDestroy {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);

  protected saisie = '';
  protected readonly numero = signal<string | null>(null);
  protected readonly messages = signal<MessageWhatsAppVue[]>([]);
  protected readonly erreur = signal<string | null>(null);
  private minuterie: ReturnType<typeof setInterval> | null = null;

  ngOnInit(): void {
    const n = this.route.snapshot.queryParamMap.get('n');
    if (n) {
      this.saisie = n;
      this.ouvrir();
    }
    this.minuterie = setInterval(() => this.charger(), 4000);
  }

  ngOnDestroy(): void {
    if (this.minuterie) clearInterval(this.minuterie);
  }

  protected ouvrir(): void {
    this.numero.set(this.saisie.trim());
    this.messages.set([]);
    this.charger();
  }

  protected decouper(contenu: string): Segment[] {
    const segments: Segment[] = [];
    for (const morceau of contenu.split(/(https?:\/\/\S+)/)) {
      if (/^https?:\/\//.test(morceau)) {
        segments.push({ texte: morceau, lien: morceau });
        continue;
      }
      morceau.split(/\*([^*\n]+)\*/).forEach((t, i) => {
        if (t) segments.push({ texte: t, gras: i % 2 === 1 });
      });
    }
    return segments;
  }

  private charger(): void {
    const n = this.numero();
    if (!n) return;
    this.api.boiteWhatsAppDemo(n).subscribe({
      next: (m) => {
        this.erreur.set(null);
        this.messages.set([...m].reverse());
      },
      error: (err: unknown) => this.erreur.set(messageErreur(err, 'Simulateur indisponible')),
    });
  }
}
