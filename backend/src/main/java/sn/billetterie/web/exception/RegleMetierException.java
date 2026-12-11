package sn.billetterie.web.exception;

/** Règle métier non respectée (HTTP 422). */
public class RegleMetierException extends RuntimeException {
    public RegleMetierException(String message) {
        super(message);
    }
}
