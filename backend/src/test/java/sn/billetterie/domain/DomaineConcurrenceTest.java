package sn.billetterie.domain;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import sn.billetterie.domain.entity.CategoriePlace;
import sn.billetterie.domain.entity.Evenement;
import sn.billetterie.domain.entity.Place;
import sn.billetterie.domain.entity.Reservation;
import sn.billetterie.domain.enums.StatutEvenement;
import sn.billetterie.domain.enums.StatutPlace;
import sn.billetterie.domain.enums.StatutReservation;
import sn.billetterie.web.exception.PlaceIndisponibleException;
import sn.billetterie.web.exception.RegleMetierException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class DomaineConcurrenceTest {

    private static final Instant MAINTENANT = Instant.parse("2026-08-10T12:00:00Z");

    @Test
    @DisplayName("Anti-survente domaine : Place#bloquer passe LIBRE -> BLOQUEE puis rejette tout second blocage")
    void blocagePlaceExclusif() {
        Evenement evenement = new Evenement(
                "orga-1", "Concert Grand Théâtre", "Soirée gala", "Dakar", MAINTENANT.plus(Duration.ofDays(15)));
        CategoriePlace categorie = evenement.ajouterCategorie("Carré Or", BigDecimal.valueOf(25_000), 20, 10);
        Place place = new Place(categorie, "A", 1);

        assertEquals(StatutPlace.LIBRE, place.getStatut());
        assertEquals("A1", place.libelle());

        UUID reservationClient1 = UUID.randomUUID();
        place.bloquer(reservationClient1);

        assertEquals(StatutPlace.BLOQUEE, place.getStatut());
        assertEquals(reservationClient1, place.getReservationId());

        // Une seconde tentative sur la même place lève immédiatement PlaceIndisponibleException (409)
        UUID reservationClient2 = UUID.randomUUID();
        assertThrows(PlaceIndisponibleException.class, () -> place.bloquer(reservationClient2));

        assertEquals("A", Place.rangPourIndex(0));
        assertEquals("Z", Place.rangPourIndex(25));
        assertEquals("AA", Place.rangPourIndex(26));
    }

    @Test
    @DisplayName("Expiration logique immédiate : Reservation#statutEffectif bascule à EXPIREE dès expiresAt atteint")
    void statutEffectifReservationAvantEtApresEcheance() {
        Evenement evenement = new Evenement(
                "orga-1", "Match Lions", "Qualifications", "Diamniadio", MAINTENANT.plus(Duration.ofDays(10)));
        CategoriePlace tribune = evenement.ajouterCategorie("Tribune", BigDecimal.valueOf(10_000), 10, 5);
        Place p1 = new Place(tribune, "A", 1);
        Place p2 = new Place(tribune, "A", 2);

        Instant expiration = MAINTENANT.plus(Duration.ofMinutes(10));
        Reservation reservation = new Reservation("client-1", evenement.getId(), MAINTENANT, expiration);
        reservation.ajouterLigne(p1);
        reservation.ajouterLigne(p2);

        assertEquals(BigDecimal.valueOf(20_000), reservation.getMontantTotal());
        assertEquals(StatutReservation.EN_ATTENTE, reservation.statutEffectif(MAINTENANT.plus(Duration.ofMinutes(9))));
        assertEquals(StatutReservation.EXPIREE, reservation.statutEffectif(expiration),
                "À l'instant exact d'échéance, la réservation n'est plus payable");
        assertEquals(StatutReservation.EXPIREE, reservation.statutEffectif(expiration.plusSeconds(30)));
    }

    @Test
    @DisplayName("Cycle de vie Événement : ouvert à la réservation uniquement si PUBLIE et dans le futur")
    void cycleDeVieEtOuvertureEvenement() {
        Instant debut = MAINTENANT.plus(Duration.ofDays(7));
        Evenement evenement = new Evenement("orga-1", "Festival Jazz", "Saint-Louis Jazz", "Saint-Louis", debut);

        assertEquals(StatutEvenement.BROUILLON, evenement.getStatut());
        assertFalse(evenement.estOuvertALaReservation(MAINTENANT),
                "Un brouillon ne doit jamais être réservable");

        evenement.publier();
        assertEquals(StatutEvenement.PUBLIE, evenement.getStatut());
        assertTrue(evenement.estOuvertALaReservation(MAINTENANT));
        assertFalse(evenement.estOuvertALaReservation(debut),
                "Un événement dont l'heure de début est atteinte n'est plus ouvert à la réservation");
        assertThrows(RegleMetierException.class, evenement::publier);

        evenement.annuler();
        assertEquals(StatutEvenement.ANNULE, evenement.getStatut());
        assertFalse(evenement.estOuvertALaReservation(MAINTENANT));
        assertThrows(RegleMetierException.class, evenement::annuler);
    }
}
