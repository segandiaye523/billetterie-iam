package sn.billetterie.web.exception;

/**
 * Ressource absente OU n'appartenant pas à l'utilisateur (HTTP 404).
 * On ne distingue pas les deux cas pour ne pas révéler l'existence d'objets d'autrui.
 */
public class RessourceIntrouvableException extends RuntimeException {
    public RessourceIntrouvableException(String message) {
        super(message);
    }
}
