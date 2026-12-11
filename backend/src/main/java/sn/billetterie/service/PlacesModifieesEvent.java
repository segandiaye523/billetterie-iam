package sn.billetterie.service;

import java.util.List;
import java.util.UUID;

import sn.billetterie.web.dto.EvenementDtos.PlaceStatut;

/** Publié dans une transaction ; diffusé en SSE uniquement après COMMIT. */
public record PlacesModifieesEvent(UUID evenementId, List<PlaceStatut> places) {
}
