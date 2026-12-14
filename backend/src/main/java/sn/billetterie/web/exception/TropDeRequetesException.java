package sn.billetterie.web.exception;

/** Quota dépassé (ex. trop de réservations sans compte depuis la même adresse IP). */
public class TropDeRequetesException extends RuntimeException {
    public TropDeRequetesException(String message) {
        super(message);
    }
}
