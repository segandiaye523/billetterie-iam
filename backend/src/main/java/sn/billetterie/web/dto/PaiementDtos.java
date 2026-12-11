package sn.billetterie.web.dto;

import java.math.BigDecimal;
import java.util.UUID;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import sn.billetterie.domain.enums.OperateurPaiement;
import sn.billetterie.domain.enums.StatutPaiement;

public final class PaiementDtos {

    private PaiementDtos() {
    }

    public record InitiationPaiementRequest(
            @NotNull UUID reservationId,
            @NotNull OperateurPaiement operateur,
            @NotBlank
            @Pattern(regexp = "^\\+?(?:[0-9][\\s-]*){8,15}$",
                     message = "Numéro de téléphone invalide (8 à 15 chiffres attendus)")
            String telephone) {
    }

    public record PaiementInitieVue(
            UUID paiementId,
            UUID reservationId,
            OperateurPaiement operateur,
            String telephoneMasque,
            BigDecimal montant,
            String referenceExterne,
            StatutPaiement statut) {
    }

    public record WebhookPayload(
            String eventId,
            UUID paiementId,
            String referenceExterne,
            String statut) {
    }

    public record WebhookResultatVue(
            String idempotencyKey,
            String statut,
            UUID reservationId,
            int billetsGeneres) {
    }

    public record SimulationRequest(
            String resultat,
            String idempotencyKey) {
    }
}
