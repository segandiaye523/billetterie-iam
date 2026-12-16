package sn.billetterie.mapper;

import sn.billetterie.dto.BilletDtos.BilletOrganisateurVue;
import sn.billetterie.dto.BilletDtos.BilletVue;
import sn.billetterie.entity.Billet;
import sn.billetterie.entity.Evenement;

/** Conversion des billets vers leurs vues API (porteur et organisateur). */
public final class BilletMapper {

    private BilletMapper() {
    }

    public static BilletOrganisateurVue versVueOrganisateur(Billet b) {
        return new BilletOrganisateurVue(
                b.getId(),
                b.getJti(),
                b.getReservationId(),
                b.getCategorieNom(),
                b.getRang(),
                b.getNumero(),
                b.getPrix(),
                b.getStatut(),
                b.getCreatedAt(),
                b.getDateScan());
    }

    /**
     * @param qrDataUrl image du QR code, générée par le service à partir du jeton signé
     */
    public static BilletVue versVue(Billet b, Evenement evt, String qrDataUrl) {
        return new BilletVue(
                b.getId(),
                b.getJti(),
                b.getReservationId(),
                b.getEvenementId(),
                evt != null ? evt.getTitre() : "",
                evt != null ? evt.getLieu() : "",
                evt != null ? evt.getDateDebut() : null,
                evt != null ? evt.getTypeEvenement() : null,
                evt != null ? evt.getImageUrl() : null,
                b.getCategorieNom(),
                b.getRang(),
                b.getNumero(),
                b.getPrix(),
                b.getStatut(),
                b.getCreatedAt(),
                b.getDateScan(),
                qrDataUrl,
                b.getJwtToken());
    }
}
