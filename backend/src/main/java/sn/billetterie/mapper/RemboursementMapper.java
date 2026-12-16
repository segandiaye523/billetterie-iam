package sn.billetterie.mapper;

import java.util.Comparator;
import java.util.List;
import java.util.stream.Collectors;

import sn.billetterie.dto.RemboursementDtos.DemandeRemboursementVue;
import sn.billetterie.entity.DemandeRemboursement;
import sn.billetterie.entity.LigneReservation;

/** Conversion des demandes de remboursement vers leur vue API. */
public final class RemboursementMapper {

    /** Tri lisible des places : catégorie, rang (A avant AA), numéro. */
    private static final Comparator<LigneReservation> ORDRE_LIGNES = Comparator
            .comparing(LigneReservation::getCategorieNom)
            .thenComparingInt(l -> l.getRang().length())
            .thenComparing(LigneReservation::getRang)
            .thenComparingInt(LigneReservation::getNumero);

    private RemboursementMapper() {
    }

    public static DemandeRemboursementVue versVue(DemandeRemboursement d,
                                                  String evenementTitre,
                                                  List<LigneReservation> lignes) {
        List<LigneReservation> triees = lignes == null
                ? List.of()
                : lignes.stream().sorted(ORDRE_LIGNES).toList();
        String resume = triees.stream()
                .map(l -> l.getCategorieNom() + " " + l.getRang() + l.getNumero())
                .collect(Collectors.joining(", "));

        return new DemandeRemboursementVue(
                d.getId(),
                d.getReservationId(),
                d.getEvenementId(),
                evenementTitre,
                d.getMontant(),
                triees.size(),
                resume,
                d.getMotif(),
                d.getStatut(),
                d.getCommentaireOrganisateur(),
                d.getCreatedAt(),
                d.getProcessedAt());
    }
}
