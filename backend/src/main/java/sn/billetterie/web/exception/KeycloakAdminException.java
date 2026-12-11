package sn.billetterie.web.exception;

/** Erreur de communication avec l'API d'administration interne de Keycloak. */
public class KeycloakAdminException extends RuntimeException {

    public KeycloakAdminException(String message, Throwable cause) {
        super(message, cause);
    }

    public KeycloakAdminException(String message) {
        super(message);
    }
}
