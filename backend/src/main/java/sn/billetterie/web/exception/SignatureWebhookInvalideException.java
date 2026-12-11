package sn.billetterie.web.exception;

/** Signature HMAC-SHA256 du webhook absente ou invalide (HTTP 401). */
public class SignatureWebhookInvalideException extends RuntimeException {
    public SignatureWebhookInvalideException(String message) {
        super(message);
    }
}
