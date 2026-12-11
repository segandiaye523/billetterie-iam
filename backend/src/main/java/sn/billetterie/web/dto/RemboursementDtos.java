package sn.billetterie.web.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import sn.billetterie.domain.enums.StatutDemandeRemboursement;

public final class RemboursementDtos {

    private RemboursementDtos() {
    }

    public record DemandeRemboursementRequest(
            @NotNull UUID reservationId,
            @NotBlank @Size(max = 500) String motif) {
    }

    public record DecisionRemboursementRequest(
            @Size(max = 500) String commentaire) {
    }

    public record DemandeRemboursementVue(
            UUID id,
            UUID reservationId,
            UUID evenementId,
            String evenementTitre,
            BigDecimal montant,
            int nbPlaces,
            String placesResume,
            String motif,
            StatutDemandeRemboursement statut,
            String commentaireOrganisateur,
            Instant createdAt,
            Instant processedAt) {
    }
}
