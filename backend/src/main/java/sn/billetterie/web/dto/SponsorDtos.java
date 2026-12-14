package sn.billetterie.web.dto;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import sn.billetterie.domain.enums.NiveauSponsor;

public final class SponsorDtos {

    private SponsorDtos() {
    }

    /** Vue publique : uniquement ce qui s'affiche sur le site. */
    public record SponsorPublicVue(UUID id, String nom, String description, String siteWeb,
                                   NiveauSponsor niveau, String logoUrl) {
    }

    public record SponsorAdminVue(UUID id, String nom, String description, String siteWeb, NiveauSponsor niveau,
                                  int ordre, boolean actif, LocalDate dateDebut, LocalDate dateFin,
                                  String logoUrl, boolean visibleAujourdhui, Instant createdAt) {
    }

    public record SponsorRequete(
            @NotBlank @Size(max = 120) String nom,
            @Size(max = 300) String description,
            @Size(max = 300)
            @Pattern(regexp = "^$|^https://[^\\s<>\"'`]+$", message = "Le site web doit commencer par https://")
            String siteWeb,
            @NotNull NiveauSponsor niveau,
            @Min(0) @Max(9999) Integer ordre,
            boolean actif,
            LocalDate dateDebut,
            LocalDate dateFin) {
    }

    public record OrdreSponsorsRequete(@NotEmpty @Size(max = 200) List<@NotNull UUID> ids) {
    }
}
