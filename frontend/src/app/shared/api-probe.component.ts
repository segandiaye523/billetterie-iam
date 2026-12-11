import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, inject, input, signal } from '@angular/core';
import { JsonPipe } from '@angular/common';

/**
 * Composant de diagnostic (J1) : appelle un endpoint de l'API et affiche la réponse.
 * Permet de vérifier la chaîne Nginx -> API -> validation JWT -> RBAC.
 */
@Component({
  selector: 'app-api-probe',
  imports: [JsonPipe],
  template: `
    <p><code>GET {{ url() }}</code>
      @if (status() !== null) {
        <strong [class.ok]="status() === 200" [class.erreur]="status() !== 200"> → HTTP {{ status() }}</strong>
      }
    </p>
    @if (data()) { <pre>{{ data() | json }}</pre> }
  `,
})
export class ApiProbeComponent implements OnInit {
  readonly url = input.required<string>();

  private readonly http = inject(HttpClient);
  protected readonly status = signal<number | null>(null);
  protected readonly data = signal<unknown>(null);

  ngOnInit(): void {
    this.http.get(this.url()).subscribe({
      next: (body) => {
        this.status.set(200);
        this.data.set(body);
      },
      error: (err: HttpErrorResponse) => this.status.set(err.status),
    });
  }
}
