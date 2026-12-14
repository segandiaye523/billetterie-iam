package sn.billetterie.web.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Future;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import sn.billetterie.domain.enums.StatutEvenement;
import sn.billetterie.domain.enums.StatutPlace;
import sn.billetterie.domain.enums.TypeEvenement;

/** DTO des événements (records immuables, regroupés pour la lisibilité). */
public final class EvenementDtos {

    private EvenementDtos() {
    }

    // ---------- Lecture publique ----------

    public record EvenementResume(UUID id, String titre, String lieu, Instant dateDebut, StatutEvenement statut,
                                  TypeEvenement typeEvenement, String imageUrl,
                                  BigDecimal prixMin, long placesDisponibles, long capaciteTotale) {
    }

    public record CategorieVue(UUID id, String nom, BigDecimal prix, int capacite, int placesParRang,
                               long disponibles) {
    }

    public record EvenementDetail(UUID id, String titre, String description, String lieu, Instant dateDebut,
                                  StatutEvenement statut, TypeEvenement typeEvenement, String imageUrl,
                                  List<CategorieVue> categories) {
    }

    /** Une place du plan de salle. Aucune donnée personnelle (pas d'acheteur). */
    public record PlaceVue(UUID id, String rang, int numero, UUID categorieId, StatutPlace statut) {
    }

    /** Diff temps réel diffusé par SSE. */
    public record PlaceStatut(UUID id, StatutPlace statut) {
    }

    // ---------- Organisateur ----------

    public record CategorieCreation(
            @NotBlank @Size(max = 100) String nom,
            @NotNull @DecimalMin("0") @Digits(integer = 12, fraction = 0) BigDecimal prix,
            @Min(1) @Max(5000) int capacite,
            @Min(1) @Max(50) int placesParRang) {
    }

    public record EvenementCreation(
            @NotBlank @Size(max = 200) String titre,
            @Size(max = 2000) String description,
            @NotBlank @Size(max = 200) String lieu,
            @NotNull @Future Instant dateDebut,
            TypeEvenement typeEvenement,
            @Size(max = 600_000) String imageUrl,
            @NotEmpty @Size(max = 10) List<@Valid @NotNull CategorieCreation> categories) {
    }

    public record EvenementModification(
            @NotBlank @Size(max = 200) String titre,
            @Size(max = 2000) String description,
            @NotBlank @Size(max = 200) String lieu,
            @NotNull @Future Instant dateDebut,
            TypeEvenement typeEvenement,
            @Size(max = 600_000) String imageUrl) {
    }

    public record CategorieStats(UUID id, String nom, BigDecimal prix, int capacite, int placesParRang,
                                 long libres, long bloquees, long vendues) {
    }

    public record EvenementOrganisateurVue(UUID id, String titre, String description, String lieu, Instant dateDebut,
                                           StatutEvenement statut, TypeEvenement typeEvenement, String imageUrl,
                                           long capaciteTotale, long libres, long bloquees,
                                           long vendues, BigDecimal recette, List<CategorieStats> categories) {
    }
}
