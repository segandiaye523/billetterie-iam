/**
 * Jetons d'accès aux commandes sans compte, gardés pour la durée de l'onglet (sessionStorage).
 * Après le paiement, l'acheteur retrouve ses billets grâce au lien reçu par e-mail ou WhatsApp.
 */
const PREFIXE = 'commande-invite:';

export function memoriserJetonCommande(reservationId: string, jeton: string): void {
  try {
    sessionStorage.setItem(PREFIXE + reservationId, jeton);
  } catch {
    /* stockage indisponible (navigation privée stricte) : le jeton reste en mémoire de la page */
  }
}

export function lireJetonCommande(reservationId: string): string | null {
  try {
    return sessionStorage.getItem(PREFIXE + reservationId);
  } catch {
    return null;
  }
}
