package sn.billetterie.web.exception;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.servlet.mvc.method.annotation.ResponseEntityExceptionHandler;

/** Erreurs au format RFC 7807 (application/problem+json), sans fuite de détails techniques. */
@RestControllerAdvice
public class GlobalExceptionHandler extends ResponseEntityExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    @ExceptionHandler(PlaceIndisponibleException.class)
    ProblemDetail placeIndisponible(PlaceIndisponibleException e) {
        return probleme(HttpStatus.CONFLICT, "Place indisponible", e.getMessage());
    }

    /** Couche 2 anti-survente : conflit détecté par le verrou optimiste (@Version). */
    @ExceptionHandler(ObjectOptimisticLockingFailureException.class)
    ProblemDetail conflitConcurrent(ObjectOptimisticLockingFailureException e) {
        log.info("Conflit de concurrence détecté par @Version : {}", e.getPersistentClassName());
        return probleme(HttpStatus.CONFLICT, "Place indisponible",
                "Une des places sélectionnées vient d'être prise par un autre client");
    }

    /** Contrainte SQL (ex. une seule réservation en attente par client et par événement). */
    @ExceptionHandler(DataIntegrityViolationException.class)
    ProblemDetail integrite(DataIntegrityViolationException e) {
        log.info("Violation de contrainte : {}", e.getMostSpecificCause().getMessage());
        return probleme(HttpStatus.CONFLICT, "Conflit", "Opération refusée : conflit avec l'état actuel des données");
    }

    @ExceptionHandler(RegleMetierException.class)
    ProblemDetail regleMetier(RegleMetierException e) {
        return probleme(HttpStatus.UNPROCESSABLE_ENTITY, "Règle métier", e.getMessage());
    }

    @ExceptionHandler(TropDeRequetesException.class)
    ProblemDetail tropDeRequetes(TropDeRequetesException e) {
        return probleme(HttpStatus.TOO_MANY_REQUESTS, "Trop de requêtes", e.getMessage());
    }

    @ExceptionHandler(RessourceIntrouvableException.class)
    ProblemDetail introuvable(RessourceIntrouvableException e) {
        return probleme(HttpStatus.NOT_FOUND, "Introuvable", e.getMessage());
    }

    @ExceptionHandler(SignatureWebhookInvalideException.class)
    ProblemDetail signatureWebhookInvalide(SignatureWebhookInvalideException e) {
        log.warn("Webhook rejeté (signature HMAC invalide) : {}", e.getMessage());
        return probleme(HttpStatus.UNAUTHORIZED, "Signature webhook invalide", e.getMessage());
    }

    @ExceptionHandler(WebhookPayloadInvalideException.class)
    ProblemDetail webhookPayloadInvalide(WebhookPayloadInvalideException e) {
        return probleme(HttpStatus.BAD_REQUEST, "Requête webhook invalide", e.getMessage());
    }

    @ExceptionHandler(KeycloakAdminException.class)
    ProblemDetail keycloakIndisponible(KeycloakAdminException e) {
        log.error("Erreur lors de l'appel à l'API Admin Keycloak : {}", e.getMessage());
        return probleme(HttpStatus.BAD_GATEWAY, "Service IAM indisponible", e.getMessage());
    }

    private static ProblemDetail probleme(HttpStatus status, String titre, String detail) {
        ProblemDetail pd = ProblemDetail.forStatusAndDetail(status, detail);
        pd.setTitle(titre);
        return pd;
    }
}
