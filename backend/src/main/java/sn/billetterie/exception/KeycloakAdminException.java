package sn.billetterie.exception;

/** Erreur de communication avec l'API d'administration interne de Keycloak. */
public class KeycloakAdminException extends RuntimeException {

    public KeycloakAdminException(String message, Throwable cause) {
        super(message, cause);
    }

    public KeycloakAdminException(String message) {
        super(message);
    }
}
