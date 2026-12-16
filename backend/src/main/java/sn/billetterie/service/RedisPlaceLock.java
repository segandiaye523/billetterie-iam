package sn.billetterie.service;

import java.time.Duration;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import sn.billetterie.dto.EvenementDtos.PlaceStatut;
import sn.billetterie.enums.StatutPlace;
import sn.billetterie.event.PlacesModifieesEvent;
import sn.billetterie.exception.PlaceIndisponibleException;

/**
 * Couche 1 anti-survente : verrou distribué + indicateur rapide d'occupation Redis par place.
 * <ul>
 *   <li>Script Lua atomique : vérifie {@code place:prise:{id}} (rejet immédiat en &lt; 1 ms sans ouvrir
 *       de transaction PostgreSQL si la place vient d'être attribuée) puis pose
 *       {@code SET lock:place:{id} <token> NX PX 5000} ;</li>
 *   <li>acquisition dans un ordre déterministe (tri des UUID) ;</li>
 *   <li>synchronisation {@code AFTER_COMMIT} sur {@link PlacesModifieesEvent} (réservation, expiration,
 *       annulation, paiement, remboursement) pour maintenir {@code place:prise:{id}} aligné sur la base ;</li>
 *   <li>libération par script Lua "compare-and-delete" : on ne supprime jamais le verrou d'un autre.</li>
 * </ul>
 * Si Redis est indisponible, on se replie sur la couche 2 (verrou optimiste PostgreSQL {@code @Version}),
 * qui suffit à garantir mathématiquement l'absence de survente.
 */
@Component
public class RedisPlaceLock {

    private static final Logger log = LoggerFactory.getLogger(RedisPlaceLock.class);
    private static final Duration TTL_VERROU = Duration.ofSeconds(5);
    private static final Duration TTL_VENDUE = Duration.ofHours(24);

    /** KEYS[1] = lock:place:{id}, KEYS[2] = place:prise:{id}, ARGV[1] = jeton, ARGV[2] = ttlMs */
    private static final DefaultRedisScript<Long> SCRIPT_ACQUISITION = new DefaultRedisScript<>(
            "if redis.call('exists', KEYS[2]) == 1 then return -1 end "
            + "if redis.call('set', KEYS[1], ARGV[1], 'NX', 'PX', ARGV[2]) then return 1 else return 0 end",
            Long.class);

    private static final DefaultRedisScript<Long> SCRIPT_LIBERATION = new DefaultRedisScript<>(
            "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
            Long.class);

    private final StringRedisTemplate redis;
    private final Duration dureeBlocage;

    public RedisPlaceLock(StringRedisTemplate redis,
                          @Value("${app.reservation.hold-duration:PT10M}") Duration dureeBlocage) {
        this.redis = redis;
        this.dureeBlocage = dureeBlocage;
    }

    public Verrou acquerir(Collection<UUID> placeIds) {
        String jeton = UUID.randomUUID().toString();
        String ttlMs = String.valueOf(TTL_VERROU.toMillis());
        List<UUID> tries = placeIds.stream().sorted().toList();
        List<String> acquises = new ArrayList<>(tries.size());
        try {
            for (UUID id : tries) {
                String cleVerrou = "lock:place:" + id;
                String clePrise = "place:prise:" + id;
                Long code = redis.execute(SCRIPT_ACQUISITION, List.of(cleVerrou, clePrise), jeton, ttlMs);
                if (code == null || code != 1L) {
                    liberer(acquises, jeton);
                    throw new PlaceIndisponibleException(code != null && code == -1L
                            ? "Cette place vient d'être prise par un autre client"
                            : "Une des places sélectionnées est en cours de réservation par un autre client");
                }
                acquises.add(cleVerrou);
            }
            return new Verrou(this, acquises, jeton);
        } catch (DataAccessException e) {
            log.warn("Redis indisponible ({}), repli sur le verrou optimiste PostgreSQL", e.getMessage());
            liberer(acquises, jeton);
            return new Verrou(this, List.of(), jeton);
        }
    }

    /**
     * Exécuté après COMMIT SQL (avant le relâchement du verrou dans le try-with-resources) :
     * maintient l'indicateur rapide d'occupation aligné avec toute transition de place.
     */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void synchroniserOccupation(PlacesModifieesEvent evenement) {
        try {
            for (PlaceStatut p : evenement.places()) {
                String clePrise = "place:prise:" + p.id();
                if (p.statut() == StatutPlace.LIBRE) {
                    redis.delete(clePrise);
                } else if (p.statut() == StatutPlace.BLOQUEE) {
                    redis.opsForValue().set(clePrise, "BLOQUEE", dureeBlocage);
                } else if (p.statut() == StatutPlace.VENDUE) {
                    redis.opsForValue().set(clePrise, "VENDUE", TTL_VENDUE);
                }
            }
        } catch (DataAccessException e) {
            log.debug("Synchronisation Redis occupation ignorée : {}", e.getMessage());
        }
    }

    private void liberer(List<String> cles, String jeton) {
        for (String cle : cles) {
            try {
                redis.execute(SCRIPT_LIBERATION, List.of(cle), jeton);
            } catch (DataAccessException e) {
                log.warn("Libération du verrou {} impossible (expirera via TTL) : {}", cle, e.getMessage());
            }
        }
    }

    /** Poignée à utiliser dans un try-with-resources. */
    public static final class Verrou implements AutoCloseable {
        private final RedisPlaceLock lock;
        private final List<String> cles;
        private final String jeton;

        private Verrou(RedisPlaceLock lock, List<String> cles, String jeton) {
            this.lock = lock;
            this.cles = cles;
            this.jeton = jeton;
        }

        @Override
        public void close() {
            lock.liberer(cles, jeton);
        }
    }
}
