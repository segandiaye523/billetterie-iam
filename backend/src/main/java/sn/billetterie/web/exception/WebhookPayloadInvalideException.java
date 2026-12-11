package sn.billetterie.web.exception;

/** Corps ou en-têtes du webhook mal formés (HTTP 400). */
public class WebhookPayloadInvalideException extends RuntimeException {
    public WebhookPayloadInvalideException(String message) {
        super(message);
    }
}
