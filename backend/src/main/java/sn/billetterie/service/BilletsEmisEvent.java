package sn.billetterie.service;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

import sn.billetterie.domain.entity.Billet;
import sn.billetterie.domain.enums.CanalLivraison;

/**
 * Publié lors de l'émission des billets ; traité en asynchrone uniquement après COMMIT.
 * {@code lienBillets} n'est renseigné que pour un achat sans compte : il contient le jeton
 * de retrait en clair, qui n'existe nulle part ailleurs (seule son empreinte est en base).
 */
public record BilletsEmisEvent(
        CanalLivraison canal,
        String emailDestinataire,
        String whatsappDestinataire,
        String nomAcheteur,
        String lienBillets,
        String titreEvenement,
        String lieuEvenement,
        Instant dateEvenement,
        BigDecimal montantTotal,
        List<Billet> billets) {
}
