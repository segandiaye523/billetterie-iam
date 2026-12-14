package sn.billetterie.web.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import sn.billetterie.domain.enums.ModeSaisieScan;
import sn.billetterie.domain.enums.ResultatScan;
import sn.billetterie.domain.enums.StatutBillet;
import sn.billetterie.domain.enums.TypeEvenement;

public final class BilletDtos {

    private BilletDtos() {
    }

    public record BilletVue(
            UUID id,
            UUID jti,
            UUID reservationId,
            UUID evenementId,
            String evenementTitre,
            String evenementLieu,
            Instant evenementDate,
            TypeEvenement evenementType,
            String evenementImageUrl,
            String categorie,
            String rang,
            int numero,
            BigDecimal prix,
            StatutBillet statut,
            Instant createdAt,
            Instant dateScan,
            String qrCodeDataUrl,
            String qrPayload) {
    }

    public record ValidationBilletRequest(
            @NotBlank @Size(max = 4096) String code,
            ModeSaisieScan mode) {
    }

    public record ValidationBilletResponse(
            boolean valide,
            ResultatScan resultat,
            String message,
            UUID jti,
            String evenementTitre,
            String evenementLieu,
            String categorie,
            String place,
            Instant scannedAt,
            Instant premierScanAt,
            ModeSaisieScan mode) {
    }

    public record HistoriqueScanVue(
            UUID id,
            ResultatScan resultat,
            String message,
            UUID jti,
            String evenementTitre,
            String categorie,
            String place,
            ModeSaisieScan mode,
            Instant scannedAt) {
    }

    public record BilletOrganisateurVue(
            UUID id,
            UUID jti,
            UUID reservationId,
            String categorie,
            String rang,
            int numero,
            BigDecimal prix,
            StatutBillet statut,
            Instant createdAt,
            Instant dateScan) {
    }
}
