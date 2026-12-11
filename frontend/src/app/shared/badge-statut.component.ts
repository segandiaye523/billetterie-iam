import { Component, input } from '@angular/core';

const LIBELLES: Record<string, string> = {
  BROUILLON: 'Brouillon',
  PUBLIE: 'Publié',
  ANNULE: 'Annulé',
  EN_ATTENTE: 'En attente de paiement',
  PAYEE: 'Payée',
  EXPIREE: 'Expirée',
  ANNULEE: 'Annulée',
  INITIE: 'En attente mobile',
  SUCCES: 'Payé',
  ECHEC: 'Échec',
  REMBOURSE: 'Remboursé',
  VALIDE: 'Billet valide',
  UTILISE: 'Déjà scanné',
  APPROUVEE: 'Remboursée',
  REFUSEE: 'Refusée',
  DEJA_UTILISE: 'Déjà utilisé',
  INVALIDE: 'Invalide',
  EXPIRE: 'Expiré',
  REFUSE: 'Refusé',
};

@Component({
  selector: 'app-badge-statut',
  template: `<span class="badge" [class]="'badge ' + statut().toLowerCase()">{{ libelle() }}</span>`,
  styles: `
    .badge { display: inline-block; padding: 2px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; background: #e5e7eb; }
    .publie, .payee, .valide, .succes, .approuvee { background: #dcfce7; color: #166534; }
    .brouillon, .en_attente, .initie { background: #fef9c3; color: #854d0e; }
    .annule, .annulee, .expiree, .rembourse, .echec, .refusee, .invalide { background: #fee2e2; color: #991b1b; }
    .deja_utilise, .refuse { background: #ffedd5; color: #c2410c; }
    .expire { background: #e2e8f0; color: #991b1b; }
    .utilise { background: #e0f2fe; color: #075985; }
  `,
})
export class BadgeStatutComponent {
  readonly statut = input.required<string>();
  readonly texte = input<string | undefined>(undefined);
  protected libelle(): string {
    return this.texte() ?? LIBELLES[this.statut()] ?? this.statut();
  }
}
