package sn.billetterie.service;

import java.io.IOException;
import java.time.Duration;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import sn.billetterie.event.PlacesModifieesEvent;
import sn.billetterie.exception.RegleMetierException;

/**
 * Diffusion temps réel de l'état des places (Server-Sent Events).
 * <p>Les changements ne sont diffusés qu'après COMMIT : un client ne voit jamais
 * une place "prise" par une transaction qui serait finalement annulée.</p>
 * <p>Mono-instance : les abonnés sont en mémoire. Pour plusieurs instances d'API,
 * relayer {@link PlacesModifieesEvent} via Redis Pub/Sub.</p>
 */
@Service
public class SsePlaceService {

    private static final Logger log = LoggerFactory.getLogger(SsePlaceService.class);
    private static final long TIMEOUT_MS = Duration.ofMinutes(30).toMillis();
    private static final int MAX_ABONNES = 5000;

    private final Map<UUID, Set<SseEmitter>> abonnes = new ConcurrentHashMap<>();
    private final AtomicInteger total = new AtomicInteger();

    public SseEmitter abonner(UUID evenementId) {
        if (total.get() >= MAX_ABONNES) {
            throw new RegleMetierException("Trop de connexions temps réel, utilisez le rafraîchissement périodique");
        }
        SseEmitter emitter = new SseEmitter(TIMEOUT_MS);
        Set<SseEmitter> groupe = abonnes.computeIfAbsent(evenementId, k -> ConcurrentHashMap.newKeySet());
        groupe.add(emitter);
        total.incrementAndGet();

        Runnable retirer = () -> {
            if (groupe.remove(emitter)) {
                total.decrementAndGet();
            }
        };
        emitter.onCompletion(retirer);
        emitter.onTimeout(retirer);
        emitter.onError(e -> retirer.run());

        try {
            emitter.send(SseEmitter.event().name("connecte").data("ok").reconnectTime(3000));
        } catch (IOException e) {
            retirer.run();
        }
        return emitter;
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void surPlacesModifiees(PlacesModifieesEvent evenement) {
        if (evenement.places().isEmpty()) {
            return;
        }
        Set<SseEmitter> groupe = abonnes.get(evenement.evenementId());
        if (groupe == null) {
            return;
        }
        for (SseEmitter emitter : groupe) {
            try {
                emitter.send(SseEmitter.event().name("places").data(evenement.places(), MediaType.APPLICATION_JSON));
            } catch (IOException | IllegalStateException e) {
                emitter.completeWithError(e);
            }
        }
    }

    /** Commentaire SSE périodique : maintient la connexion ouverte à travers Nginx et détecte les clients partis. */
    @Scheduled(fixedRate = 20_000)
    public void battementDeCoeur() {
        abonnes.values().forEach(groupe -> groupe.forEach(emitter -> {
            try {
                emitter.send(SseEmitter.event().comment("ping"));
            } catch (IOException | IllegalStateException e) {
                emitter.completeWithError(e);
            }
        }));
        log.debug("SSE : {} abonné(s)", total.get());
    }
}
