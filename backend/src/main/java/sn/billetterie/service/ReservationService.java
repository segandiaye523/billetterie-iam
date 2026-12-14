package sn.billetterie.service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import sn.billetterie.domain.entity.Evenement;
import sn.billetterie.domain.entity.Place;
import sn.billetterie.domain.entity.Reservation;
import sn.billetterie.domain.enums.StatutPlace;
import sn.billetterie.domain.enums.StatutReservation;
import sn.billetterie.repository.EvenementRepository;
import sn.billetterie.repository.PlaceRepository;
import sn.billetterie.repository.ReservationRepository;
import sn.billetterie.web.dto.EvenementDtos.PlaceStatut;
import sn.billetterie.web.dto.ReservationDtos.LigneVue;
import sn.billetterie.web.dto.ReservationDtos.ReservationRequest;
import sn.billetterie.web.dto.ReservationDtos.ReservationVue;
import sn.billetterie.web.exception.RegleMetierException;
import sn.billetterie.web.exception.RessourceIntrouvableException;

/**
 * Réservation sans survente, en deux couches :
 * <ol>
 *   <li>verrou Redis par place, acquis AVANT la transaction et relâché APRÈS le commit ;</li>
 *   <li>dans la transaction : contrôle {@code statut = LIBRE} + verrou optimiste {@code @Version}
 *       + contrainte CHECK en base. C'est cette couche qui fait foi.</li>
 * </ol>
 */
@Service
public class ReservationService {

    public static final int MAX_PLACES = 6;
    /** Préfixe des identifiants client des achats sans compte (jamais un "sub" Keycloak, qui est un UUID). */
    public static final String PREFIXE_INVITE = "invite:";
    private static final Logger log = LoggerFactory.getLogger(ReservationService.class);

    private final EvenementRepository evenements;
    private final PlaceRepository places;
    private final ReservationRepository reservations;
    private final RedisPlaceLock verrous;
    private final TransactionTemplate tx;
    private final ApplicationEventPublisher evenementsApplicatifs;
    private final Clock horloge;
    private final Duration dureeBlocage;

    public ReservationService(EvenementRepository evenements, PlaceRepository places,
                              ReservationRepository reservations, RedisPlaceLock verrous,
                              TransactionTemplate tx, ApplicationEventPublisher evenementsApplicatifs,
                              Clock horloge,
                              @Value("${app.reservation.hold-duration:PT10M}") Duration dureeBlocage) {
        this.evenements = evenements;
        this.places = places;
        this.reservations = reservations;
        this.verrous = verrous;
        this.tx = tx;
        this.evenementsApplicatifs = evenementsApplicatifs;
        this.horloge = horloge;
        this.dureeBlocage = dureeBlocage;
    }

    // -------------------------------------------------------------------------
    // Création
    // -------------------------------------------------------------------------

    public ReservationVue reserver(String clientId, ReservationRequest demande) {
        return reserver(clientId, demande, null);
    }

    /**
     * Réservation sans compte : l'identifiant client est propre à cette commande
     * ({@code invite:<uuid>}) et l'accès ultérieur se fait avec le jeton dont on reçoit l'empreinte.
     */
    public ReservationVue reserverInvite(ReservationRequest demande, String empreinteJetonAcces) {
        return reserver(PREFIXE_INVITE + UUID.randomUUID(), demande, empreinteJetonAcces);
    }

    private ReservationVue reserver(String clientId, ReservationRequest demande, String empreinteJetonAcces) {
        Set<UUID> placeIds = new LinkedHashSet<>(demande.placeIds());
        if (placeIds.isEmpty() || placeIds.size() > MAX_PLACES) {
            throw new RegleMetierException("Une réservation compte de 1 à " + MAX_PLACES + " places");
        }
        // Le verrou Redis englobe toute la transaction : il n'est relâché qu'après COMMIT
        try (RedisPlaceLock.Verrou ignored = verrous.acquerir(placeIds)) {
            return tx.execute(statut -> creerDansTransaction(clientId, demande.evenementId(), placeIds,
                    empreinteJetonAcces));
        }
    }

    private ReservationVue creerDansTransaction(String clientId, UUID evenementId, Set<UUID> placeIds,
                                                String empreinteJetonAcces) {
        Instant maintenant = horloge.instant();
        Evenement evenement = evenements.findById(evenementId)
                .orElseThrow(() -> new RessourceIntrouvableException("Événement introuvable"));
        if (!evenement.estOuvertALaReservation(maintenant)) {
            throw new RegleMetierException("Cet événement n'est pas ouvert à la réservation");
        }
        if (reservations.existsByClientIdAndEvenementIdAndStatut(clientId, evenementId, StatutReservation.EN_ATTENTE)) {
            throw new RegleMetierException(
                    "Vous avez déjà une réservation en attente pour cet événement : finalisez-la ou annulez-la");
        }

        List<Place> selection = places.findPourReservation(placeIds, evenementId);
        if (selection.size() != placeIds.size()) {
            throw new RessourceIntrouvableException("Place inconnue pour cet événement");
        }

        Reservation reservation = new Reservation(clientId, evenementId, maintenant, maintenant.plus(dureeBlocage));
        if (empreinteJetonAcces != null) {
            reservation.marquerInvite(empreinteJetonAcces);
        }
        for (Place place : selection) {
            place.bloquer(reservation.getId()); // lève PlaceIndisponibleException si déjà prise
            reservation.ajouterLigne(place);
        }
        reservations.save(reservation);
        // Force l'UPDATE ... WHERE version = ? maintenant (et non au commit) pour traduire un conflit en 409
        places.flush();

        evenementsApplicatifs.publishEvent(new PlacesModifieesEvent(evenementId,
                selection.stream().map(p -> new PlaceStatut(p.getId(), p.getStatut())).toList()));
        log.info("Réservation {} créée : {} place(s), expire à {}", reservation.getId(), selection.size(),
                reservation.getExpiresAt());
        return versVue(reservation, evenement.getTitre(), maintenant);
    }

    // -------------------------------------------------------------------------
    // Annulation / expiration
    // -------------------------------------------------------------------------

    public void annuler(String clientId, UUID reservationId) {
        tx.executeWithoutResult(statut -> {
            Reservation r = reservations.findByIdAndClientId(reservationId, clientId)
                    .orElseThrow(() -> new RessourceIntrouvableException("Réservation introuvable"));
            if (!terminer(r.getId(), r.getEvenementId(), StatutReservation.ANNULEE)) {
                throw new RegleMetierException("Cette réservation n'est plus en attente");
            }
        });
    }

    /** Appelé par la tâche planifiée, une transaction par réservation. */
    public boolean expirer(UUID reservationId, UUID evenementId) {
        return Boolean.TRUE.equals(tx.execute(statut -> terminer(reservationId, evenementId, StatutReservation.EXPIREE)));
    }

    /**
     * EN_ATTENTE -> nouveau statut, de façon atomique. Si la transition échoue (déjà payée,
     * expirée ou annulée par un traitement concurrent), on ne touche à aucune place.
     */
    private boolean terminer(UUID reservationId, UUID evenementId, StatutReservation nouveau) {
        if (reservations.changerStatut(reservationId, StatutReservation.EN_ATTENTE, nouveau) == 0) {
            return false;
        }
        List<UUID> liberees = places.findIdsByReservation(reservationId, StatutPlace.BLOQUEE);
        places.liberer(reservationId, StatutPlace.LIBRE, StatutPlace.BLOQUEE);
        evenementsApplicatifs.publishEvent(new PlacesModifieesEvent(evenementId,
                liberees.stream().map(id -> new PlaceStatut(id, StatutPlace.LIBRE)).toList()));
        log.info("Réservation {} -> {} ({} place(s) libérée(s))", reservationId, nouveau, liberees.size());
        return true;
    }

    // -------------------------------------------------------------------------
    // Lecture
    // -------------------------------------------------------------------------

    public ReservationVue consulter(String clientId, UUID reservationId) {
        return tx.execute(statut -> {
            Reservation r = reservations.findByIdAndClientId(reservationId, clientId)
                    .orElseThrow(() -> new RessourceIntrouvableException("Réservation introuvable"));
            String titre = evenements.findById(r.getEvenementId()).map(Evenement::getTitre).orElse("");
            return versVue(r, titre, horloge.instant());
        });
    }

    public List<ReservationVue> mesReservations(String clientId) {
        return tx.execute(statut -> {
            List<Reservation> liste = reservations.findByClientIdOrderByCreatedAtDesc(clientId);
            Map<UUID, String> titres = evenements.findAllById(
                            liste.stream().map(Reservation::getEvenementId).distinct().toList())
                    .stream().collect(Collectors.toMap(Evenement::getId, Evenement::getTitre, (a, b) -> a));
            Instant maintenant = horloge.instant();
            return liste.stream()
                    .map(r -> versVue(r, titres.getOrDefault(r.getEvenementId(), ""), maintenant))
                    .toList();
        });
    }

    private static ReservationVue versVue(Reservation r, String titre, Instant maintenant) {
        List<LigneVue> lignes = r.getLignes().stream()
                .map(l -> new LigneVue(l.getPlaceId(), l.getCategorieNom(), l.getRang(), l.getNumero(), l.getPrix()))
                .toList();
        return new ReservationVue(r.getId(), r.getEvenementId(), titre, r.statutEffectif(maintenant),
                r.getMontantTotal(), r.getExpiresAt(), r.getCreatedAt(), maintenant, lignes);
    }
}
