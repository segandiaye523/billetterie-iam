package sn.billetterie.repository;

import java.util.UUID;

import sn.billetterie.domain.enums.StatutPlace;

/** Projection : nombre de places par (événement, catégorie, statut). */
public record ComptagePlaces(UUID evenementId, UUID categorieId, StatutPlace statut, Long total) {
}
