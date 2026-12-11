import { DatePipe } from '@angular/common';
import {
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import jsQR from 'jsqr';
import { ApiService, messageErreur } from '../../../core/api/api.service';
import {
  HistoriqueScanVue,
  ModeSaisieScan,
  ValidationBilletResponse,
} from '../../../core/api/models';
import { BadgeStatutComponent } from '../../../shared/badge-statut.component';

@Component({
  selector: 'app-scan',
  imports: [FormsModule, DatePipe, BadgeStatutComponent],
  template: `
    <div class="controleur-shell">
      <header class="barre-controle">
        <div class="titre-bloc">
          <h1>🏟️ Contrôle d’accès</h1>
          <p>Scan QR caméra, lecture photo ou saisie secours JTI / JWT</p>
        </div>
        <div class="compteurs" aria-label="Compteurs de la session">
          <div class="compteur ok-box">
            <span class="nb">{{ nbValides() }}</span>
            <span class="lbl">Validés</span>
          </div>
          <div class="compteur ko-box">
            <span class="nb">{{ nbRefuses() }}</span>
            <span class="lbl">Refusés</span>
          </div>
        </div>
      </header>

      @if (erreur()) {
        <section class="alerte-erreur" role="alert">
          <span>⚠️ {{ erreur() }}</span>
          <button type="button" class="btn-fermer-alerte" (click)="erreur.set(null)">✕</button>
        </section>
      }

      @if (dernierResultat(); as res) {
        <section
          class="bandeau-resultat"
          [class.res-valide]="res.resultat === 'VALIDE'"
          [class.res-deja-utilise]="res.resultat === 'DEJA_UTILISE'"
          [class.res-expire]="res.resultat === 'EXPIRE'"
          [class.res-invalide]="res.resultat === 'INVALIDE'"
          role="status"
          aria-live="assertive"
        >
          <div class="bandeau-entete">
            @if (res.resultat === 'VALIDE') {
              <div class="verdict">✅ BILLET VALIDE — ENTRÉE AUTORISÉE</div>
            } @else if (res.resultat === 'DEJA_UTILISE') {
              <div class="verdict">⚠️ DÉJÀ UTILISÉ — ENTRÉE REFUSÉE</div>
            } @else if (res.resultat === 'EXPIRE') {
              <div class="verdict">⌛ BILLET EXPIRÉ — ENTRÉE REFUSÉE</div>
            } @else {
              <div class="verdict">⛔ BILLET INVALIDE — ENTRÉE REFUSÉE</div>
            }
            <span class="badge-mode">{{ res.mode === 'CAMERA' ? '📷 QR' : '⌨️ MANUEL' }}</span>
          </div>

          @if (res.categorie || res.place) {
            <div class="place-massive">
              @if (res.categorie) {
                <span>{{ res.categorie }}</span>
              }
              @if (res.categorie && res.place) {
                <span class="sep">·</span>
              }
              @if (res.place) {
                <span>Place {{ res.place }}</span>
              }
            </div>
          }

          @if (res.evenementTitre) {
            <p class="res-evenement">
              <strong>{{ res.evenementTitre }}</strong>
              @if (res.evenementLieu) {
                <span> — 📍 {{ res.evenementLieu }}</span>
              }
            </p>
          }

          @if (res.resultat === 'DEJA_UTILISE' && res.premierScanAt) {
            <div class="alerte-premier-scan">
              🕒 1er scan enregistré le
              <strong>{{ res.premierScanAt | date: 'dd/MM/yyyy à HH:mm:ss' }}</strong>
            </div>
          }

          <p class="res-message">{{ res.message }}</p>

          <div class="bandeau-pied">
            <div class="res-meta">
              @if (res.jti) {
                <span>JTI : <code>{{ res.jti }}</code></span>
              }
              <span>Contrôlé à {{ res.scannedAt | date: 'HH:mm:ss' }}</span>
            </div>
            <button type="button" class="btn-suivant" (click)="preparerScanSuivant()">
              🔄 Scanner suivant
            </button>
          </div>
        </section>
      }

      <div class="grille-modes">
        <!-- MODE 1 : Caméra en direct + Import image QR -->
        <section class="carte-contraste">
          <div class="entete-mode">
            <h2>1. Scan QR Code</h2>
            @if (cameraActive()) {
              <span class="pilule-live">● CAMÉRA ACTIVE</span>
            }
          </div>

          <div class="actions-camera">
            @if (!cameraActive()) {
              <button
                type="button"
                class="btn-action btn-primaire"
                [disabled]="validationEnCours()"
                (click)="activerCamera()"
              >
                📷 Activer la caméra
              </button>
            } @else {
              <button
                type="button"
                class="btn-action btn-stop"
                (click)="arreterCamera()"
              >
                ⏹ Arrêter la caméra
              </button>
            }

            <label class="btn-action btn-image" [class.desactive]="validationEnCours()">
              🖼️ Lire une image QR (PNG/Photo)
              <input
                type="file"
                accept="image/*"
                [disabled]="validationEnCours()"
                (change)="surFichierQr($event)"
                hidden
              />
            </label>
          </div>

          <div class="zone-video" [class.visible]="cameraActive()">
            <video #videoEl autoplay playsinline muted></video>
            <div class="viseur" aria-hidden="true">
              <div class="cadre-visee"></div>
              <span class="aide-visee">Placez le QR code du billet dans le cadre</span>
            </div>
          </div>

          @if (!cameraActive()) {
            <p class="astuce-mode">
              Sur mobile, activez la caméra arrière. Sur poste fixe sans webcam, importez directement
              le PNG téléchargé depuis « Mes billets ».
            </p>
          }
        </section>

        <!-- MODE 2 : Saisie manuelle de secours -->
        <section class="carte-contraste">
          <div class="entete-mode">
            <h2>2. Mode secours — Saisie manuelle</h2>
          </div>
          <p class="astuce-mode">
            Écran fissuré ou QR illisible ? Saisissez l’identifiant <strong>JTI (UUID)</strong>
            imprimé sur le billet ou collez le <strong>jeton JWT complet</strong>.
          </p>

          <form (ngSubmit)="validerManuellement()" class="form-manuel">
            <label for="champ-code-manuel" class="lbl-contraste">
              Identifiant JTI ou code JWT du billet
            </label>
            <input
              id="champ-code-manuel"
              type="text"
              name="codeManuel"
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
              placeholder="Ex. 550e8400-e29b-41d4-a716-446655440000 ou eyJhbGci..."
              [(ngModel)]="codeManuel"
              [disabled]="validationEnCours()"
            />
            <button
              type="submit"
              class="btn-action btn-manuel"
              [disabled]="validationEnCours() || !codeManuel.trim()"
            >
              {{ validationEnCours() ? '⏳ Vérification en cours…' : '⌨️ Valider manuellement' }}
            </button>
          </form>
        </section>
      </div>

      <!-- HISTORIQUE DES SCANS -->
      <section class="carte-contraste bloc-historique">
        <div class="entete-historique">
          <h2>📋 Historique des contrôles ({{ historique().length }})</h2>
          <button type="button" class="btn-rafraichir" (click)="chargerHistorique()">
            ↻ Actualiser
          </button>
        </div>

        @if (chargementHistorique()) {
          <p class="etat-vide">Chargement de l’historique…</p>
        } @else if (historique().length === 0) {
          <p class="etat-vide">Aucun contrôle enregistré sur cette session.</p>
        } @else {
          <ul class="liste-scans">
            @for (s of historique(); track s.id) {
              <li
                class="ligne-scan"
                [class.ligne-ok]="s.resultat === 'VALIDE'"
                [class.ligne-warn]="s.resultat === 'DEJA_UTILISE'"
                [class.ligne-ko]="s.resultat === 'INVALIDE' || s.resultat === 'EXPIRE'"
              >
                <div class="scan-gauche">
                  <div class="scan-badges">
                    <app-badge-statut
                      [statut]="s.resultat"
                      [texte]="s.resultat === 'VALIDE' ? 'Entrée validée' : undefined"
                    />
                    <span class="mode-tag">{{ s.mode === 'CAMERA' ? '📷 Caméra/QR' : '⌨️ Manuel' }}</span>
                    <span class="heure-tag">{{ s.scannedAt | date: 'dd/MM HH:mm:ss' }}</span>
                  </div>

                  <div class="scan-details">
                    @if (s.evenementTitre) {
                      <strong>{{ s.evenementTitre }}</strong>
                    }
                    @if (s.categorie || s.place) {
                      <span class="place-chip">
                        {{ s.categorie }}{{ s.categorie && s.place ? ' · ' : '' }}{{ s.place ? 'Place ' + s.place : '' }}
                      </span>
                    }
                  </div>

                  <p class="scan-msg">{{ s.message }}</p>
                </div>

                @if (s.jti) {
                  <div class="scan-jti">
                    <code>{{ jtiCourt(s.jti) }}</code>
                  </div>
                }
              </li>
            }
          </ul>
        }
      </section>
    </div>
  `,
  styles: `
    .controleur-shell {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }

    .barre-controle {
      background: #0f172a;
      color: #f8fafc;
      border-radius: 12px;
      padding: 18px 20px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      flex-wrap: wrap;
      border: 2px solid #1e293b;
    }
    .titre-bloc h1 {
      margin: 0 0 4px;
      font-size: 1.4rem;
      letter-spacing: -0.01em;
    }
    .titre-bloc p {
      margin: 0;
      color: #cbd5e1;
      font-size: 13px;
    }

    .compteurs {
      display: flex;
      gap: 12px;
    }
    .compteur {
      min-width: 92px;
      padding: 8px 14px;
      border-radius: 10px;
      display: flex;
      flex-direction: column;
      align-items: center;
      font-weight: 700;
    }
    .ok-box {
      background: #14532d;
      color: #dcfce7;
      border: 2px solid #22c55e;
    }
    .ko-box {
      background: #7f1d1d;
      color: #fee2e2;
      border: 2px solid #ef4444;
    }
    .compteur .nb {
      font-size: 1.5rem;
      line-height: 1.1;
    }
    .compteur .lbl {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }

    .alerte-erreur {
      background: #7f1d1d;
      color: #fff;
      border: 2px solid #ef4444;
      border-radius: 10px;
      padding: 14px 16px;
      font-weight: 600;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
    }
    .btn-fermer-alerte {
      background: rgba(255, 255, 255, 0.2);
      color: #fff;
      padding: 4px 10px;
      font-weight: 700;
    }

    /* Grand bandeau de verdict ultra-contrasté (plein soleil / stade) */
    .bandeau-resultat {
      color: #fff;
      border-radius: 14px;
      padding: 22px 24px;
      box-shadow: 0 10px 25px rgba(15, 23, 42, 0.25);
      border: 3px solid rgba(255, 255, 255, 0.35);
    }
    .res-valide {
      background: #15803d;
    }
    .res-deja-utilise {
      background: #c2410c;
    }
    .res-expire {
      background: #334155;
    }
    .res-invalide {
      background: #b91c1c;
    }

    .bandeau-entete {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
      flex-wrap: wrap;
    }
    .verdict {
      font-size: 1.45rem;
      font-weight: 900;
      letter-spacing: 0.02em;
      line-height: 1.2;
    }
    .badge-mode {
      background: rgba(0, 0, 0, 0.3);
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 700;
      white-space: nowrap;
    }

    .place-massive {
      margin: 14px 0 8px;
      font-size: 2.1rem;
      font-weight: 900;
      background: rgba(0, 0, 0, 0.22);
      display: inline-flex;
      align-items: center;
      gap: 10px;
      padding: 8px 18px;
      border-radius: 10px;
      flex-wrap: wrap;
    }
    .place-massive .sep {
      opacity: 0.7;
    }

    .res-evenement {
      margin: 6px 0;
      font-size: 1.1rem;
    }
    .alerte-premier-scan {
      margin: 10px 0;
      padding: 10px 14px;
      background: rgba(0, 0, 0, 0.28);
      border-left: 4px solid #fde047;
      border-radius: 6px;
      font-size: 1rem;
    }
    .res-message {
      margin: 8px 0 14px;
      font-size: 1rem;
      font-weight: 600;
      opacity: 0.96;
    }

    .bandeau-pied {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
      padding-top: 12px;
      border-top: 1px solid rgba(255, 255, 255, 0.28);
    }
    .res-meta {
      display: flex;
      gap: 14px;
      flex-wrap: wrap;
      font-size: 13px;
    }
    .res-meta code {
      background: rgba(0, 0, 0, 0.3);
      padding: 2px 8px;
      border-radius: 4px;
      color: #fff;
      word-break: break-all;
    }
    .btn-suivant {
      background: #fff;
      color: #0f172a;
      font-weight: 800;
      font-size: 15px;
      padding: 10px 18px;
      border-radius: 8px;
    }

    .grille-modes {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(310px, 1fr));
      gap: 16px;
    }

    .carte-contraste {
      background: #fff;
      border: 2px solid #cbd5e1;
      border-radius: 12px;
      padding: 18px;
    }
    .entete-mode {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      margin-bottom: 12px;
    }
    .entete-mode h2,
    .entete-historique h2 {
      margin: 0;
      font-size: 1.15rem;
      color: #0f172a;
    }
    .pilule-live {
      background: #dcfce7;
      color: #15803d;
      font-size: 12px;
      font-weight: 800;
      padding: 4px 10px;
      border-radius: 999px;
    }

    .actions-camera {
      display: flex;
      gap: 10px;
      flex-wrap: wrap;
      margin-bottom: 12px;
    }
    .btn-action {
      min-height: 48px;
      padding: 12px 16px;
      border-radius: 8px;
      font-size: 15px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      cursor: pointer;
      text-align: center;
      flex: 1 1 200px;
    }
    .btn-primaire {
      background: #00853f;
      color: #fff;
    }
    .btn-stop {
      background: #b91c1c;
      color: #fff;
    }
    .btn-image {
      background: #0f172a;
      color: #fff;
    }
    .btn-image.desactive {
      opacity: 0.6;
      pointer-events: none;
    }
    .btn-manuel {
      background: #1e293b;
      color: #fff;
      width: 100%;
    }
    button:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }

    .zone-video {
      display: none;
      position: relative;
      background: #000;
      border-radius: 10px;
      overflow: hidden;
      aspect-ratio: 4 / 3;
      max-height: 360px;
      width: 100%;
    }
    .zone-video.visible {
      display: block;
    }
    .zone-video video {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .viseur {
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      pointer-events: none;
      background: radial-gradient(transparent 48%, rgba(0, 0, 0, 0.58) 72%);
    }
    .cadre-visee {
      width: 62%;
      max-width: 220px;
      aspect-ratio: 1 / 1;
      border: 3px solid #4ade80;
      border-radius: 14px;
      box-shadow: 0 0 0 2px rgba(0, 0, 0, 0.5);
    }
    .aide-visee {
      margin-top: 10px;
      background: rgba(15, 23, 42, 0.85);
      color: #fff;
      font-size: 12px;
      font-weight: 600;
      padding: 4px 10px;
      border-radius: 999px;
    }

    .astuce-mode {
      margin: 0 0 12px;
      font-size: 13px;
      color: #334155;
      line-height: 1.45;
    }

    .form-manuel {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .lbl-contraste {
      font-size: 13px;
      font-weight: 700;
      color: #0f172a;
    }
    .form-manuel input {
      min-height: 48px;
      padding: 12px 14px;
      font-size: 16px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      border: 2px solid #475569;
      border-radius: 8px;
      color: #0f172a;
      background: #f8fafc;
    }
    .form-manuel input:focus {
      outline: none;
      border-color: #00853f;
      background: #fff;
    }

    .entete-historique {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      margin-bottom: 14px;
    }
    .btn-rafraichir {
      background: #f1f5f9;
      color: #0f172a;
      border: 1px solid #cbd5e1;
      font-weight: 600;
      padding: 6px 12px;
    }
    .etat-vide {
      margin: 0;
      color: #475569;
      font-size: 14px;
    }

    .liste-scans {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .ligne-scan {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
      padding: 12px 14px;
      border-radius: 8px;
      border: 1px solid #e2e8f0;
      border-left: 5px solid #94a3b8;
      background: #f8fafc;
    }
    .ligne-ok {
      border-left-color: #15803d;
      background: #f0fdf4;
    }
    .ligne-warn {
      border-left-color: #c2410c;
      background: #fff7ed;
    }
    .ligne-ko {
      border-left-color: #b91c1c;
      background: #fef2f2;
    }

    .scan-badges {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      margin-bottom: 4px;
    }
    .mode-tag,
    .heure-tag {
      font-size: 12px;
      color: #475569;
      font-weight: 600;
    }
    .scan-details {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      font-size: 14px;
      color: #0f172a;
    }
    .place-chip {
      background: #0f172a;
      color: #fff;
      font-size: 12px;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 999px;
    }
    .scan-msg {
      margin: 4px 0 0;
      font-size: 13px;
      color: #334155;
    }
    .scan-jti code {
      background: #e2e8f0;
      color: #0f172a;
      padding: 3px 8px;
      border-radius: 4px;
      font-size: 12px;
    }

    @media (max-width: 600px) {
      .verdict {
        font-size: 1.2rem;
      }
      .place-massive {
        font-size: 1.6rem;
      }
    }
  `,
})
export class ScanComponent implements OnInit, OnDestroy {
  @ViewChild('videoEl') private videoRef?: ElementRef<HTMLVideoElement>;

  private readonly api = inject(ApiService);

  protected readonly cameraActive = signal(false);
  protected readonly validationEnCours = signal(false);
  protected readonly dernierResultat = signal<ValidationBilletResponse | null>(null);
  protected readonly historique = signal<HistoriqueScanVue[]>([]);
  protected readonly chargementHistorique = signal(true);
  protected readonly erreur = signal<string | null>(null);

  protected codeManuel = '';

  protected readonly nbValides = computed(
    () => this.historique().filter((s) => s.resultat === 'VALIDE').length,
  );
  protected readonly nbRefuses = computed(
    () => this.historique().filter((s) => s.resultat !== 'VALIDE').length,
  );

  private mediaStream: MediaStream | null = null;
  private timerDecode?: ReturnType<typeof setInterval>;
  private canvasHorsEcran: HTMLCanvasElement | null = null;
  private dernierCodeCamera: string | null = null;
  private dernierCodeCameraTs = 0;

  ngOnInit(): void {
    this.chargerHistorique();
  }

  ngOnDestroy(): void {
    this.arreterCamera();
  }

  protected chargerHistorique(): void {
    this.api.historiqueScans().subscribe({
      next: (scans) => {
        this.historique.set(scans);
        this.chargementHistorique.set(false);
      },
      error: (err: unknown) => {
        this.erreur.set(messageErreur(err, 'Impossible de charger l’historique des contrôles'));
        this.chargementHistorique.set(false);
      },
    });
  }

  protected async activerCamera(): Promise<void> {
    this.erreur.set(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.erreur.set(
        'Caméra non supportée sur ce navigateur. Utilisez l’import d’image QR ou la saisie manuelle.',
      );
      return;
    }

    this.arreterCamera();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
      });
      this.mediaStream = stream;
      const video = this.videoRef?.nativeElement;
      if (!video) {
        this.arreterCamera();
        return;
      }
      video.srcObject = stream;
      await video.play();
      this.cameraActive.set(true);
      this.timerDecode = setInterval(() => this.decoderFrameVideo(), 180);
    } catch {
      this.arreterCamera();
      this.erreur.set(
        'Accès à la caméra refusé ou indisponible. Vous pouvez importer une image QR ou saisir le JTI manuellement.',
      );
    }
  }

  protected arreterCamera(): void {
    if (this.timerDecode) {
      clearInterval(this.timerDecode);
      this.timerDecode = undefined;
    }
    if (this.mediaStream) {
      for (const track of this.mediaStream.getTracks()) {
        track.stop();
      }
      this.mediaStream = null;
    }
    const video = this.videoRef?.nativeElement;
    if (video) {
      video.srcObject = null;
    }
    this.cameraActive.set(false);
  }

  protected surFichierQr(event: Event): void {
    const input = event.target as HTMLInputElement | null;
    const fichier = input?.files?.[0];
    if (!fichier) return;

    this.erreur.set(null);
    const urlObjet = URL.createObjectURL(fichier);
    const image = new Image();

    image.onload = () => {
      try {
        const canvas = this.obtenirCanvas();
        canvas.width = image.naturalWidth || image.width;
        canvas.height = image.naturalHeight || image.height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx || canvas.width === 0 || canvas.height === 0) {
          this.erreur.set('Impossible de lire l’image sélectionnée.');
          return;
        }
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const qr = jsQR(imgData.data, imgData.width, imgData.height);
        if (!qr || !qr.data.trim()) {
          this.erreur.set(
            'Aucun QR code détecté sur cette image. Vérifiez la netteté ou utilisez la saisie manuelle.',
          );
          return;
        }
        this.soumettreValidation(qr.data.trim(), 'CAMERA');
      } finally {
        URL.revokeObjectURL(urlObjet);
        if (input) input.value = '';
      }
    };

    image.onerror = () => {
      URL.revokeObjectURL(urlObjet);
      if (input) input.value = '';
      this.erreur.set('Format d’image invalide ou illisible.');
    };

    image.src = urlObjet;
  }

  protected validerManuellement(): void {
    const code = this.codeManuel.trim();
    if (!code || this.validationEnCours()) return;
    this.soumettreValidation(code, 'MANUEL', () => {
      this.codeManuel = '';
    });
  }

  protected preparerScanSuivant(): void {
    this.dernierResultat.set(null);
    this.dernierCodeCamera = null;
    this.dernierCodeCameraTs = 0;
  }

  protected jtiCourt(jti: string): string {
    return jti.length > 12 ? `${jti.slice(0, 8)}…${jti.slice(-4)}` : jti;
  }

  private decoderFrameVideo(): void {
    if (this.validationEnCours()) return;
    const video = this.videoRef?.nativeElement;
    if (
      !video ||
      video.readyState < HTMLMediaElement.HAVE_ENOUGH_DATA ||
      video.videoWidth === 0 ||
      video.videoHeight === 0
    ) {
      return;
    }

    const canvas = this.obtenirCanvas();
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const qr = jsQR(imgData.data, imgData.width, imgData.height);
    const code = qr?.data.trim();
    if (!code) return;

    const maintenant = Date.now();
    if (code === this.dernierCodeCamera && maintenant - this.dernierCodeCameraTs < 3000) {
      return;
    }

    this.dernierCodeCamera = code;
    this.dernierCodeCameraTs = maintenant;
    this.soumettreValidation(code, 'CAMERA');
  }

  private soumettreValidation(
    code: string,
    mode: ModeSaisieScan,
    apresSucces?: () => void,
  ): void {
    this.validationEnCours.set(true);
    this.erreur.set(null);

    this.api.validerBillet(code, mode).subscribe({
      next: (res) => {
        this.validationEnCours.set(false);
        this.dernierResultat.set(res);
        const entreeLocale: HistoriqueScanVue = {
          id: `local-${Date.now()}`,
          resultat: res.resultat,
          message: res.message,
          jti: res.jti,
          evenementTitre: res.evenementTitre,
          categorie: res.categorie,
          place: res.place,
          mode: res.mode,
          scannedAt: res.scannedAt,
        };
        this.historique.update((liste) => [entreeLocale, ...liste]);
        this.chargerHistorique();
        apresSucces?.();
      },
      error: (err: unknown) => {
        this.validationEnCours.set(false);
        this.erreur.set(messageErreur(err, 'Échec de la vérification du billet'));
      },
    });
  }

  private obtenirCanvas(): HTMLCanvasElement {
    if (!this.canvasHorsEcran) {
      this.canvasHorsEcran = document.createElement('canvas');
    }
    return this.canvasHorsEcran;
  }
}
