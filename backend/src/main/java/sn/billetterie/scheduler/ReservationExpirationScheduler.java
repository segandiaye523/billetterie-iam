package sn.billetterie.scheduler;

import java.time.Clock;
import java.util.List;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import sn.billetterie.domain.enums.StatutReservation;
import sn.billetterie.repository.ReservationRepository;
import sn.billetterie.repository.ReservationRepository.ReservationEchue;
import sn.billetterie.service.ReservationService;

/**
 * Libère automatiquement les places des réservations non payées après 10 minutes.
 * Idempotent et sûr en multi-instance : chaque expiration est une transition
 * conditionnelle {@code EN_ATTENTE -> EXPIREE} ; une seule instance peut la réussir.
 */
@Component
public class ReservationExpirationScheduler {

    private static final Logger log = LoggerFactory.getLogger(ReservationExpirationScheduler.class);
    private static final int LOT = 200;

    private final ReservationRepository reservations;
    private final ReservationService service;
    private final Clock horloge;

    public ReservationExpirationScheduler(ReservationRepository reservations, ReservationService service, Clock horloge) {
        this.reservations = reservations;
        this.service = service;
        this.horloge = horloge;
    }

    @Scheduled(fixedDelayString = "${app.reservation.expiration-scan:PT15S}", initialDelayString = "PT20S")
    public void expirerReservationsEchues() {
        List<ReservationEchue> echues = reservations.findEchues(
                StatutReservation.EN_ATTENTE, horloge.instant(), PageRequest.of(0, LOT));
        int expirees = 0;
        for (ReservationEchue r : echues) {
            try {
                if (service.expirer(r.id(), r.evenementId())) {
                    expirees++;
                }
            } catch (RuntimeException e) {
                log.error("Expiration de la réservation {} impossible", r.id(), e);
            }
        }
        if (expirees > 0) {
            log.info("{} réservation(s) expirée(s), places libérées", expirees);
        }
    }
}
