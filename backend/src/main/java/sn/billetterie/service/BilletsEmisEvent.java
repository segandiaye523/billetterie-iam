package sn.billetterie.service;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

import sn.billetterie.domain.entity.Billet;

/** Publié lors de l'émission des billets ; traité en asynchrone uniquement après COMMIT. */
public record BilletsEmisEvent(
        String emailDestinataire,
        String titreEvenement,
        String lieuEvenement,
        Instant dateEvenement,
        BigDecimal montantTotal,
        List<Billet> billets) {
}
