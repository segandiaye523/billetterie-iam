import { Component, OnDestroy, OnInit, computed, input, output, signal } from '@angular/core';

/**
 * Compte à rebours jusqu'à `expiresAt`, corrigé du décalage d'horloge client/serveur
 * (`serveurMaintenant` = heure du serveur au moment de la réponse).
 */
@Component({
  selector: 'app-compte-a-rebours',
  template: `
    <span class="cr" [class.urgent]="restantMs() < 60000" [class.fini]="restantMs() === 0">
      @if (restantMs() > 0) { ⏳ {{ minutes() }}:{{ secondes() }} } @else { Délai écoulé }
    </span>
  `,
  styles: `
    .cr { font-variant-numeric: tabular-nums; font-weight: 700; font-size: 1.4rem; color: var(--vert); }
    .urgent { color: #d97706; }
    .fini { color: var(--rouge); }
  `,
})
export class CompteAReboursComponent implements OnInit, OnDestroy {
  readonly expiresAt = input.required<string>();
  readonly serveurMaintenant = input<string | null>(null);
  readonly expire = output<void>();

  protected readonly restantMs = signal(0);
  protected readonly minutes = computed(() => String(Math.floor(this.restantMs() / 60000)).padStart(2, '0'));
  protected readonly secondes = computed(() => String(Math.floor((this.restantMs() % 60000) / 1000)).padStart(2, '0'));

  private timer?: ReturnType<typeof setInterval>;
  private decalageMs = 0;
  private emis = false;

  ngOnInit(): void {
    const serveur = this.serveurMaintenant();
    this.decalageMs = serveur ? new Date(serveur).getTime() - Date.now() : 0;
    this.tick();
    this.timer = setInterval(() => this.tick(), 250);
  }

  ngOnDestroy(): void {
    clearInterval(this.timer);
  }

  private tick(): void {
    const restant = Math.max(0, new Date(this.expiresAt()).getTime() - (Date.now() + this.decalageMs));
    this.restantMs.set(restant);
    if (restant === 0 && !this.emis) {
      this.emis = true;
      clearInterval(this.timer);
      this.expire.emit();
    }
  }
}
