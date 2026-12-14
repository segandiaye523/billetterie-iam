import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ApiService, messageErreur } from '../../core/api/api.service';
import { lireJetonCommande, memoriserJetonCommande } from '../../core/api/jetons-commande';
import {
  BilletVue,
  CanalLivraison,
  LivraisonVue,
  OperateurPaiement,
  PaiementInitieVue,
  ReservationVue,
} from '../../core/api/models';
import { CompteAReboursComponent } from '../../shared/compte-a-rebours.component';

const CLE_LIVRAISON = 'commande-livraison:';

/**
 * Commande sans compte : coordonnées de livraison (WhatsApp ou e-mail), paiement Mobile Money,
 * puis billets QR. Accessible avec le jeton reçu à la réservation, ou via le lien
 * « /commande/{id}#t=… » envoyé après le paiement (le fragment ne part jamais au serveur web).
 */
@Component({
  selector: 'app-commande-invite',
  imports: [FormsModule, RouterLink, DatePipe, DecimalPipe, CompteAReboursComponent],
  template: `
    @if (!jeton()) {
      <section class="carte etat">
        <h1>Lien incomplet ou expiré</h1>
        <p>
          Utilisez le lien reçu par WhatsApp ou par e-mail après votre paiement, ou recommencez votre
          réservation depuis le catalogue.
        </p>
        <a class="btn" routerLink="/">Voir les événements</a>
      </section>
    } @else if (chargement()) {
      <section class="carte etat">Chargement de votre commande…</section>
    } @else {
    @if (reservation(); as r) {
      <section class="carte entete">
        <div>
          <span class="surtitre">Votre commande</span>
          <h1>{{ r.evenementTitre }}</h1>
          <p class="meta">
            {{ r.lignes.length }} place(s) · {{ r.montantTotal | number }} FCFA · réf.
            <code>{{ r.id.slice(0, 8).toUpperCase() }}</code>
          </p>
        </div>
        @if (r.statut === 'EN_ATTENTE') {
          <div class="bloc-chrono">
            <span>Places bloquées pendant</span>
            <app-compte-a-rebours
              [expiresAt]="r.expiresAt"
              [serveurMaintenant]="r.serveurMaintenant"
              (expire)="rafraichir()"
            />
          </div>
        }
      </section>

      @if (erreur()) {
        <section class="carte alerte" role="alert">⚠️ {{ erreur() }}</section>
      }

      @switch (r.statut) {
        @case ('EN_ATTENTE') {
          <div class="mise-en-page">
            <div class="colonne-principale">
              @if (paiement(); as p) {
                <!-- Étape 3 : validation sur le téléphone (simulateur) -->
                <section class="carte simulateur" [class.wave]="p.operateur === 'WAVE'" [class.om]="p.operateur === 'ORANGE_MONEY'">
                  <div class="sim-entete">
                    <span class="pastille" [class.wave]="p.operateur === 'WAVE'" [class.om]="p.operateur === 'ORANGE_MONEY'">
                      {{ libelleOperateur(p.operateur) }}
                    </span>
                    <h2>Validez le paiement sur votre téléphone</h2>
                  </div>
                  <dl class="sim-details">
                    <div><dt>Montant</dt><dd>{{ p.montant | number }} FCFA</dd></div>
                    <div><dt>Mobile débité</dt><dd>{{ p.telephoneMasque }}</dd></div>
                    <div><dt>Référence</dt><dd><code>{{ p.referenceExterne }}</code></dd></div>
                    @if (livraison(); as l) {
                      <div>
                        <dt>Billets envoyés</dt>
                        <dd>{{ l.canal === 'WHATSAPP' ? 'WhatsApp' : 'E-mail' }} · {{ l.destinationMasquee }}</dd>
                      </div>
                    }
                  </dl>
                  <p class="sim-aide">
                    Démo : simulez la réponse de l’opérateur (webhook signé HMAC, même circuit qu’en production).
                  </p>
                  <div class="sim-actions">
                    <button type="button" class="btn-ok" [disabled]="enCours()" (click)="simuler(p, 'SUCCES')">
                      ✅ Confirmer le paiement
                    </button>
                    <button type="button" class="secondaire btn-refus" [disabled]="enCours()" (click)="simuler(p, 'ECHEC')">
                      ❌ Simuler un refus
                    </button>
                  </div>
                  <button type="button" class="lien" [disabled]="enCours()" (click)="paiement.set(null)">
                    ← Modifier mes informations
                  </button>
                </section>
              } @else {
                <form class="carte formulaire" (ngSubmit)="payer(r)">
                  <!-- Étape 1 : livraison des billets -->
                  <div class="etape">
                    <span class="numero">1</span>
                    <div>
                      <h2>Comment recevoir vos billets ?</h2>
                      <p class="aide">Vos billets QR vous sont envoyés directement, dès le paiement validé.</p>
                    </div>
                  </div>

                  <div class="choix-canal" role="radiogroup" aria-label="Moyen de réception des billets">
                    <button
                      type="button"
                      role="radio"
                      class="canal whatsapp"
                      [class.actif]="canal() === 'WHATSAPP'"
                      [attr.aria-checked]="canal() === 'WHATSAPP'"
                      (click)="canal.set('WHATSAPP')"
                    >
                      <span class="icone" aria-hidden="true">
                        <svg viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.4.8 3.2.7.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.2-.2-.4-.3Z"/></svg>
                      </span>
                      <span class="texte"><strong>WhatsApp</strong><small>Sur votre téléphone</small></span>
                    </button>
                    <button
                      type="button"
                      role="radio"
                      class="canal email"
                      [class.actif]="canal() === 'EMAIL'"
                      [attr.aria-checked]="canal() === 'EMAIL'"
                      (click)="canal.set('EMAIL')"
                    >
                      <span class="icone" aria-hidden="true">✉️</span>
                      <span class="texte"><strong>E-mail</strong><small>Billets QR en pièce jointe</small></span>
                    </button>
                  </div>

                  @if (canal() === 'WHATSAPP') {
                    <label class="champ">
                      <span>Numéro WhatsApp *</span>
                      <div class="groupe-tel">
                        <span class="indicatif">🇸🇳 +221</span>
                        <input
                          name="whatsapp"
                          type="tel"
                          inputmode="tel"
                          autocomplete="tel"
                          placeholder="77 123 45 67"
                          [ngModel]="whatsapp()"
                          (ngModelChange)="whatsapp.set($event ?? '')"
                        />
                      </div>
                      @if (whatsapp().trim() && !whatsappValide()) {
                        <small class="indice-erreur">Numéro invalide : 9 chiffres (ex. 77 123 45 67) ou format international (+33…).</small>
                      }
                    </label>
                  } @else {
                    <label class="champ">
                      <span>Adresse e-mail *</span>
                      <input
                        name="email"
                        type="email"
                        autocomplete="email"
                        placeholder="vous@exemple.sn"
                        maxlength="254"
                        [ngModel]="email()"
                        (ngModelChange)="email.set($event ?? '')"
                      />
                      @if (email().trim() && !emailValide()) {
                        <small class="indice-erreur">Adresse e-mail invalide.</small>
                      }
                    </label>
                  }

                  <label class="champ">
                    <span>Votre nom <small>(facultatif, pour personnaliser le message)</small></span>
                    <input
                      name="nom"
                      autocomplete="name"
                      maxlength="80"
                      placeholder="Ex. Awa Diop"
                      [ngModel]="nom()"
                      (ngModelChange)="nom.set($event ?? '')"
                    />
                  </label>

                  <!-- Étape 2 : paiement -->
                  <div class="etape">
                    <span class="numero">2</span>
                    <div>
                      <h2>Paiement Mobile Money</h2>
                      <p class="aide">Vous validerez le montant sur votre téléphone.</p>
                    </div>
                  </div>

                  <div class="choix-op">
                    <button type="button" class="carte-op wave" [class.actif]="operateur() === 'WAVE'" (click)="operateur.set('WAVE')">
                      <strong>Wave</strong><small>Instantané</small>
                    </button>
                    <button type="button" class="carte-op om" [class.actif]="operateur() === 'ORANGE_MONEY'" (click)="operateur.set('ORANGE_MONEY')">
                      <strong>Orange Money</strong><small>Orange Sénégal</small>
                    </button>
                  </div>

                  @if (canal() === 'WHATSAPP') {
                    <label class="case">
                      <input type="checkbox" name="meme" [ngModel]="memeNumero()" (ngModelChange)="memeNumero.set($event)" />
                      <span>Payer avec le même numéro que WhatsApp</span>
                    </label>
                  }
                  @if (canal() === 'EMAIL' || !memeNumero()) {
                    <label class="champ">
                      <span>Numéro {{ libelleOperateur(operateur()) }} *</span>
                      <div class="groupe-tel">
                        <span class="indicatif">🇸🇳 +221</span>
                        <input
                          name="telephone"
                          type="tel"
                          inputmode="tel"
                          placeholder="77 123 45 67"
                          [ngModel]="telephone()"
                          (ngModelChange)="telephone.set($event ?? '')"
                        />
                      </div>
                      @if (telephone().trim() && !telephoneValide()) {
                        <small class="indice-erreur">Saisissez un mobile sénégalais à 9 chiffres.</small>
                      }
                    </label>
                  }

                  <button type="submit" class="btn-payer" [class.om]="operateur() === 'ORANGE_MONEY'" [disabled]="!formulaireValide() || enCours()">
                    {{ enCours() ? 'Envoi en cours…' : 'Payer ' + (r.montantTotal | number) + ' FCFA' }}
                  </button>
                  <p class="mention">
                    🔒 Vos coordonnées servent uniquement à vous envoyer vos billets. Paiement sécurisé, billets signés
                    numériquement.
                  </p>
                </form>
              }
            </div>

            <aside class="carte recap">
              <h2>Votre commande</h2>
              <ul>
                @for (l of r.lignes; track l.placeId) {
                  <li>
                    <span>{{ l.categorie }} · <strong>{{ l.rang }}{{ l.numero }}</strong></span>
                    <span>{{ l.prix | number }} FCFA</span>
                  </li>
                }
              </ul>
              <div class="total"><span>Total</span><strong>{{ r.montantTotal | number }} FCFA</strong></div>
              <button type="button" class="secondaire annuler" [disabled]="enCours()" (click)="annuler(r)">
                Annuler et libérer les places
              </button>
            </aside>
          </div>
        }

        @case ('PAYEE') {
          <section class="carte succes">
            <div class="succes-icone" aria-hidden="true">✓</div>
            <div class="succes-texte">
              <h2>Paiement confirmé, vos billets sont prêts&nbsp;!</h2>
              @if (livraison(); as l) {
                <p>
                  Nous les avons envoyés par <strong>{{ l.canal === 'WHATSAPP' ? 'WhatsApp' : 'e-mail' }}</strong>
                  à <strong>{{ l.destinationMasquee }}</strong>. Vous pouvez aussi les enregistrer dès maintenant.
                </p>
                <a class="btn secondaire" [href]="l.canal === 'WHATSAPP' ? lienSimulateur() : '/mail/'" target="_blank" rel="noopener">
                  {{ l.canal === 'WHATSAPP' ? '💬 Ouvrir le simulateur WhatsApp (démo)' : '📬 Ouvrir la boîte e-mail (démo)' }}
                </a>
              } @else {
                <p>Présentez le QR code de chaque billet à l’entrée. Il est à usage unique.</p>
              }
            </div>
          </section>

          <div class="grille-billets">
            @for (b of billets(); track b.id) {
              <article class="carte billet" [class.inactif]="b.statut !== 'VALIDE'">
                <div class="billet-tete">
                  <span class="cat">{{ b.categorie }}</span>
                  <strong class="place">Place {{ b.rang }}{{ b.numero }}</strong>
                </div>
                <img [src]="b.qrCodeDataUrl" [alt]="'QR code du billet ' + b.rang + b.numero" width="200" height="200" />
                <p class="billet-evt">{{ b.evenementTitre }}</p>
                <p class="billet-meta">📍 {{ b.evenementLieu }} · {{ b.evenementDate | date: 'dd/MM/yyyy HH:mm' }}</p>
                @if (b.statut !== 'VALIDE') {
                  <span class="statut">{{ b.statut === 'UTILISE' ? 'Déjà utilisé' : 'Plus valable' }}</span>
                }
                <a class="btn" [href]="b.qrCodeDataUrl" [download]="'billet-' + b.rang + b.numero + '.png'">⬇ Télécharger</a>
              </article>
            } @empty {
              <section class="carte etat">Génération des billets…</section>
            }
          </div>
          <p class="pied">
            Gardez le lien reçu : il vous permet de retrouver vos billets à tout moment.
            <a routerLink="/">Voir d’autres événements →</a>
          </p>
        }

        @default {
          <section class="carte etat">
            <h2>{{ r.statut === 'EXPIREE' ? 'Le délai de paiement est écoulé' : 'Commande annulée' }}</h2>
            <p>Les places ont été remises en vente. Vous pouvez en choisir de nouvelles.</p>
            <a class="btn" [routerLink]="['/evenements', r.evenementId]">Choisir d’autres places</a>
          </section>
        }
      }
    } @else {
      <section class="carte etat">
        <h1>Commande introuvable</h1>
        <p>Ce lien n’est pas valide. Vérifiez le message reçu, ou recommencez depuis le catalogue.</p>
        <a class="btn" routerLink="/">Voir les événements</a>
      </section>
    }
    }
  `,
  styles: `
    :host { display: block; }
    .etat { text-align: center; padding: 36px 24px; }
    .etat h1, .etat h2 { margin: 0 0 8px; }
    .etat p { color: var(--texte-secondaire); margin: 0 0 16px; }
    .entete { display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; }
    .surtitre { font-size: 11.5px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: var(--vert); }
    .entete h1 { margin: 4px 0; font-size: 1.45rem; }
    .meta { margin: 0; color: var(--texte-secondaire); font-size: 14px; }
    .bloc-chrono { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; font-size: 12.5px; color: var(--texte-secondaire); }
    .alerte { border-color: #fecaca; background: #fff5f5; color: var(--rouge); font-weight: 600; }

    .mise-en-page { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: 18px; align-items: start; }
    @media (max-width: 900px) { .mise-en-page { grid-template-columns: 1fr; } .recap { order: -1; } }
    .colonne-principale > .carte { margin-top: 0; }

    .formulaire { display: flex; flex-direction: column; gap: 14px; }
    .etape { display: flex; gap: 12px; align-items: flex-start; }
    .etape:not(:first-child) { margin-top: 10px; padding-top: 18px; border-top: 1px solid var(--bord); }
    .numero {
      flex: none; width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center;
      background: var(--vert); color: #fff; font-weight: 800; font-size: 14px;
    }
    .etape h2 { margin: 2px 0 2px; font-size: 1.1rem; }
    .aide { margin: 0; color: var(--texte-secondaire); font-size: 13px; }

    .choix-canal, .choix-op { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .canal, .carte-op {
      display: flex; align-items: center; gap: 12px; padding: 14px; text-align: left;
      background: #fff; color: var(--texte); border: 2px solid var(--bord); border-radius: 12px; font-weight: 500;
    }
    .canal:hover:not(.actif), .carte-op:hover:not(.actif) { background: #f8fafc; border-color: #cbd5e1; transform: none; }
    .canal .icone { width: 40px; height: 40px; border-radius: 10px; display: grid; place-items: center; font-size: 20px; flex: none; }
    .canal.whatsapp .icone { background: #dcfce7; color: #16a34a; }
    .canal.email .icone { background: #e0f2fe; }
    .canal .texte, .carte-op { flex-direction: column; align-items: flex-start; }
    .canal .texte { display: flex; }
    .canal small, .carte-op small { color: var(--texte-secondaire); font-size: 12px; font-weight: 500; }
    .canal.actif.whatsapp { border-color: #16a34a; background: #f0fdf4; box-shadow: 0 0 0 3px rgba(22, 163, 74, 0.12); }
    .canal.actif.email { border-color: #0284c7; background: #f0f9ff; box-shadow: 0 0 0 3px rgba(2, 132, 199, 0.12); }
    .carte-op { gap: 2px; }
    .carte-op.wave.actif { border-color: #1d9bf0; background: #eff8ff; }
    .carte-op.om.actif { border-color: #f97316; background: #fff7ed; }
    .carte-op.wave strong { color: #0b78c2; }
    .carte-op.om strong { color: #ea580c; }

    .champ { display: flex; flex-direction: column; gap: 6px; font-size: 13.5px; font-weight: 600; }
    .champ small { font-weight: 500; color: var(--texte-secondaire); }
    .champ input { font: inherit; font-weight: 400; padding: 11px 12px; border: 1px solid var(--bord); border-radius: 10px; background: #fff; }
    .champ input:focus { outline: 2px solid rgba(5, 150, 105, 0.3); border-color: var(--vert); }
    .groupe-tel { display: flex; }
    .groupe-tel .indicatif {
      display: grid; place-items: center; padding: 0 12px; background: #f8fafc; border: 1px solid var(--bord);
      border-right: 0; border-radius: 10px 0 0 10px; font-weight: 600; font-size: 13.5px; white-space: nowrap;
    }
    .groupe-tel input { flex: 1; min-width: 0; border-radius: 0 10px 10px 0; }
    .champ .indice-erreur { color: var(--rouge); font-weight: 600; }
    .case { display: flex; align-items: center; gap: 9px; font-size: 13.5px; font-weight: 500; }
    .case input { width: 18px; height: 18px; accent-color: var(--vert); }

    .btn-payer { padding: 14px; font-size: 1rem; font-weight: 800; background: #0b78c2; }
    .btn-payer:hover:not(:disabled) { background: #0a669f; }
    .btn-payer.om { background: #ea580c; }
    .btn-payer.om:hover:not(:disabled) { background: #c2410c; }
    .mention { margin: 0; font-size: 12px; color: var(--texte-secondaire); text-align: center; }

    .recap h2 { margin: 0 0 12px; font-size: 1.05rem; }
    .recap ul { list-style: none; margin: 0; padding: 0; }
    .recap li { display: flex; justify-content: space-between; gap: 10px; padding: 8px 0; border-bottom: 1px dashed var(--bord); font-size: 13.5px; }
    .recap .total { display: flex; justify-content: space-between; align-items: baseline; padding: 12px 0; font-weight: 700; }
    .recap .total strong { font-size: 1.25rem; color: var(--vert-fonce); }
    .annuler { width: 100%; font-size: 13px; }

    .simulateur { border-width: 2px; }
    .simulateur.wave { border-color: #93c5fd; }
    .simulateur.om { border-color: #fdba74; }
    .sim-entete { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
    .sim-entete h2 { margin: 0; font-size: 1.15rem; }
    .pastille { padding: 4px 10px; border-radius: 999px; font-weight: 800; font-size: 12px; color: #fff; }
    .pastille.wave { background: #1d9bf0; }
    .pastille.om { background: #f97316; }
    .sim-details { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; margin: 0 0 12px; }
    .sim-details div { background: #f8fafc; border: 1px solid var(--bord); border-radius: 10px; padding: 10px 12px; }
    .sim-details dt { font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--texte-secondaire); font-weight: 700; }
    .sim-details dd { margin: 2px 0 0; font-weight: 700; font-size: 14px; word-break: break-all; }
    .sim-aide { font-size: 13px; color: var(--texte-secondaire); margin: 0 0 12px; }
    .sim-actions { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }
    .btn-ok { background: var(--vert); }
    .btn-refus { color: var(--rouge); }
    .lien { background: none; border: 0; color: var(--vert-fonce); padding: 0; font-weight: 600; font-size: 13px; }
    .lien:hover:not(:disabled) { background: none; text-decoration: underline; transform: none; }

    .succes { display: flex; gap: 18px; align-items: flex-start; border-color: #a7f3d0; background: linear-gradient(135deg, #ecfdf5, #fff); }
    .succes-icone {
      flex: none; width: 52px; height: 52px; border-radius: 50%; display: grid; place-items: center;
      background: var(--vert); color: #fff; font-size: 28px; font-weight: 800;
    }
    .succes h2 { margin: 2px 0 6px; }
    .succes p { margin: 0 0 12px; color: var(--texte-secondaire); }
    .grille-billets { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 16px; }
    .billet { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 6px; margin: 0; }
    .billet.inactif { opacity: 0.6; }
    .billet-tete { display: flex; flex-direction: column; }
    .billet .cat { font-size: 12px; font-weight: 700; color: var(--vert-fonce); text-transform: uppercase; letter-spacing: 0.04em; }
    .billet .place { font-size: 1.3rem; }
    .billet img { border: 1px solid var(--bord); border-radius: 10px; padding: 6px; background: #fff; }
    .billet-evt { margin: 0; font-weight: 700; font-size: 13.5px; }
    .billet-meta { margin: 0 0 6px; font-size: 12.5px; color: var(--texte-secondaire); }
    .billet .statut { font-size: 12px; font-weight: 700; color: var(--rouge); }
    .succes .btn, .billet .btn { text-decoration: none; }
    .pied { text-align: center; color: var(--texte-secondaire); font-size: 13.5px; margin-top: 18px; }
    .pied a { margin-left: 6px; font-weight: 600; }
  `,
})
export class CommandeInviteComponent implements OnInit {
  readonly id = input.required<string>();

  private readonly api = inject(ApiService);
  private readonly router = inject(Router);

  protected readonly jeton = signal<string | null>(null);
  protected readonly reservation = signal<ReservationVue | null>(null);
  protected readonly billets = signal<BilletVue[]>([]);
  protected readonly chargement = signal(true);
  protected readonly enCours = signal(false);
  protected readonly erreur = signal<string | null>(null);
  protected readonly paiement = signal<PaiementInitieVue | null>(null);
  protected readonly livraison = signal<LivraisonVue | null>(null);

  // Formulaire
  protected readonly canal = signal<CanalLivraison>('WHATSAPP');
  protected readonly whatsapp = signal('');
  protected readonly email = signal('');
  protected readonly nom = signal('');
  protected readonly operateur = signal<OperateurPaiement>('WAVE');
  protected readonly memeNumero = signal(true);
  protected readonly telephone = signal('');

  protected readonly whatsappValide = computed(() => {
    const n = nettoyer(this.whatsapp()).replace(/^00/, '+');
    return /^7[05678]\d{7}$/.test(n) || /^\+?221 ?7[05678]\d{7}$/.test(n) || /^\+[1-9]\d{7,14}$/.test(n);
  });
  protected readonly emailValide = computed(() => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(this.email().trim()));
  private readonly numeroPaiement = computed(() => {
    const source = this.canal() === 'WHATSAPP' && this.memeNumero() ? this.whatsapp() : this.telephone();
    return nettoyer(source).replace(/^(\+221|00221|221)(?=\d{9}$)/, '');
  });
  protected readonly telephoneValide = computed(() => /^7[05678]\d{7}$/.test(this.numeroPaiement()));
  protected readonly formulaireValide = computed(() => {
    const contact = this.canal() === 'WHATSAPP' ? this.whatsappValide() : this.emailValide();
    return contact && this.telephoneValide();
  });

  ngOnInit(): void {
    // Lien reçu après paiement : /commande/{id}#t=<jeton>. On le garde puis on l'efface de la barre d'adresse.
    const fragment = window.location.hash;
    if (fragment.startsWith('#t=')) {
      const j = decodeURIComponent(fragment.slice(3));
      memoriserJetonCommande(this.id(), j);
      history.replaceState(history.state, '', window.location.pathname + window.location.search);
    }
    this.jeton.set(lireJetonCommande(this.id()));
    this.livraison.set(lireLivraison(this.id()));
    if (this.jeton()) {
      this.rafraichir();
    } else {
      this.chargement.set(false);
    }
  }

  protected rafraichir(): void {
    const jeton = this.jeton();
    if (!jeton) return;
    this.api.commandeInvite(this.id(), jeton).subscribe({
      next: (r) => {
        this.reservation.set(r);
        this.chargement.set(false);
        if (r.statut !== 'EN_ATTENTE') this.paiement.set(null);
        if (r.statut === 'PAYEE') this.chargerBillets();
      },
      error: () => {
        this.reservation.set(null);
        this.chargement.set(false);
      },
    });
  }

  protected payer(r: ReservationVue): void {
    const jeton = this.jeton();
    if (!jeton || !this.formulaireValide() || this.enCours()) return;
    this.enCours.set(true);
    this.erreur.set(null);
    const whatsapp = this.canal() === 'WHATSAPP' ? nettoyer(this.whatsapp()) : null;
    this.api
      .payerCommandeInvite(r.id, jeton, {
        operateur: this.operateur(),
        telephone: this.numeroPaiement(),
        canal: this.canal(),
        email: this.canal() === 'EMAIL' ? this.email().trim() : null,
        whatsapp,
        nom: this.nom().trim() || null,
      })
      .subscribe({
        next: (res) => {
          this.enCours.set(false);
          this.paiement.set(res.paiement);
          this.livraison.set(res.livraison);
          memoriserLivraison(r.id, res.livraison);
        },
        error: (err: unknown) => {
          this.enCours.set(false);
          this.erreur.set(messageErreur(err, 'Impossible de lancer le paiement'));
          this.rafraichir();
        },
      });
  }

  protected simuler(p: PaiementInitieVue, resultat: 'SUCCES' | 'ECHEC'): void {
    const jeton = this.jeton();
    if (!jeton || this.enCours()) return;
    this.enCours.set(true);
    this.erreur.set(null);
    this.api.simulerPaiementInvite(this.id(), jeton, p.paiementId, resultat).subscribe({
      next: () => {
        this.enCours.set(false);
        this.paiement.set(null);
        if (resultat === 'ECHEC') {
          this.erreur.set(
            'Paiement refusé par l’opérateur (solde insuffisant ?). Vos places restent bloquées : vous pouvez réessayer.',
          );
        }
        this.rafraichir();
      },
      error: (err: unknown) => {
        this.enCours.set(false);
        this.erreur.set(messageErreur(err, 'La confirmation du paiement a échoué'));
        this.rafraichir();
      },
    });
  }

  protected annuler(r: ReservationVue): void {
    const jeton = this.jeton();
    if (!jeton || this.enCours()) return;
    this.enCours.set(true);
    this.api.annulerCommandeInvite(r.id, jeton).subscribe({
      next: () => {
        this.enCours.set(false);
        this.router.navigate(['/evenements', r.evenementId]);
      },
      error: (err: unknown) => {
        this.enCours.set(false);
        this.erreur.set(messageErreur(err, 'Impossible d’annuler la commande'));
        this.rafraichir();
      },
    });
  }

  protected lienSimulateur(): string {
    const n = nettoyer(this.whatsapp());
    return '/simulateur-whatsapp' + (n ? '?n=' + encodeURIComponent(n) : '');
  }

  protected libelleOperateur(op: OperateurPaiement): string {
    return op === 'WAVE' ? 'Wave' : 'Orange Money';
  }

  private chargerBillets(): void {
    const jeton = this.jeton();
    if (!jeton) return;
    this.api.billetsInvite(this.id(), jeton).subscribe({
      next: (b) => this.billets.set(b),
      error: (err: unknown) => this.erreur.set(messageErreur(err, 'Impossible de charger vos billets')),
    });
  }
}

function nettoyer(valeur: string): string {
  return valeur.replace(/[\s.\-()]/g, '');
}

function memoriserLivraison(id: string, l: LivraisonVue): void {
  try {
    sessionStorage.setItem(CLE_LIVRAISON + id, JSON.stringify(l));
  } catch {
    /* ignoré */
  }
}

function lireLivraison(id: string): LivraisonVue | null {
  try {
    const brut = sessionStorage.getItem(CLE_LIVRAISON + id);
    return brut ? (JSON.parse(brut) as LivraisonVue) : null;
  } catch {
    return null;
  }
}
