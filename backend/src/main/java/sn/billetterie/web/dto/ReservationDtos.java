package sn.billetterie.web.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import sn.billetterie.domain.enums.StatutReservation;

public final class ReservationDtos {

    private ReservationDtos() {
    }

    public record ReservationRequest(
            @NotNull UUID evenementId,
            @NotEmpty @Size(max = 6, message = "6 places maximum par réservation") List<@NotNull UUID> placeIds) {
    }

    public record LigneVue(UUID placeId, String categorie, String rang, int numero, BigDecimal prix) {
    }

    /**
     * {@code serveurMaintenant} permet au client de corriger le décalage de son horloge
     * pour afficher un compte à rebours exact.
     */
    public record ReservationVue(UUID id, UUID evenementId, String evenementTitre, StatutReservation statut,
                                 BigDecimal montantTotal, Instant expiresAt, Instant createdAt,
                                 Instant serveurMaintenant, List<LigneVue> lignes) {
    }
}
