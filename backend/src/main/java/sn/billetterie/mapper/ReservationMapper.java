package sn.billetterie.mapper;

import java.time.Instant;
import java.util.List;

import sn.billetterie.dto.ReservationDtos.LigneVue;
import sn.billetterie.dto.ReservationDtos.ReservationVue;
import sn.billetterie.entity.Reservation;

/** Conversion des réservations vers leur vue API. */
public final class ReservationMapper {

    private ReservationMapper() {
    }

    /**
     * @param maintenant instant de référence (horloge du service) pour le statut effectif et le compte à rebours
     */
    public static ReservationVue versVue(Reservation r, String titre, Instant maintenant) {
        List<LigneVue> lignes = r.getLignes().stream()
                .map(l -> new LigneVue(l.getPlaceId(), l.getCategorieNom(), l.getRang(), l.getNumero(), l.getPrix()))
                .toList();
        return new ReservationVue(r.getId(), r.getEvenementId(), titre, r.statutEffectif(maintenant),
                r.getMontantTotal(), r.getExpiresAt(), r.getCreatedAt(), maintenant, lignes);
    }
}
