package sn.billetterie.service;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.Locale;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import sn.billetterie.web.exception.SignatureWebhookInvalideException;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;

class HmacWebhookVerificationTest {

    private static final String SECRET_VALIDE = "secret_hmac_wave_orange_money_2026_dakar";
    private static final String MAUVAIS_SECRET = "secret_attaquant_forgeron_2026_invalide";

    private final PaiementService paiementService = new PaiementService(
            null, null, null, null, null, null, null, null, null, null, null, null,
            Clock.systemUTC(), SECRET_VALIDE, "https://localhost");

    @Test
    @DisplayName("Webhook signé HMAC-SHA256 valide (sha256=...) est accepté")
    void signatureHmacValideAcceptee() {
        byte[] payload = "{\"eventId\":\"evt-001\",\"referenceExterne\":\"SIM-123\",\"statut\":\"SUCCES\"}"
                .getBytes(StandardCharsets.UTF_8);

        String hex = paiementService.calculerHmacHex(payload);

        assertDoesNotThrow(() -> paiementService.verifierSignatureHmac(payload, "sha256=" + hex));
        assertDoesNotThrow(() -> paiementService.verifierSignatureHmac(payload, "SHA256=" + hex.toUpperCase(Locale.ROOT)));
    }

    @Test
    @DisplayName("Rejet immédiat (401) si la signature est calculée avec une mauvaise clé secrète")
    void rejetMauvaiseCleSecrete() {
        byte[] payload = "{\"eventId\":\"evt-002\",\"referenceExterne\":\"SIM-456\",\"statut\":\"SUCCES\"}"
                .getBytes(StandardCharsets.UTF_8);

        String signatureAttaquant = "sha256=" + PaiementService.calculerHmacHex(payload, MAUVAIS_SECRET);

        assertThrows(SignatureWebhookInvalideException.class,
                () -> paiementService.verifierSignatureHmac(payload, signatureAttaquant));
    }

    @Test
    @DisplayName("Rejet immédiat (401) si le payload brut est altéré d'un seul caractère après signature")
    void rejetPayloadAltereDunSeulCaractere() {
        byte[] payloadOriginal = "{\"eventId\":\"evt-003\",\"referenceExterne\":\"SIM-789\",\"statut\":\"ECHEC\"}"
                .getBytes(StandardCharsets.UTF_8);
        String signatureOriginale = "sha256=" + paiementService.calculerHmacHex(payloadOriginal);

        // Modification d'un seul caractère dans le corps JSON brut
        byte[] payloadAltere = "{\"eventId\":\"evt-003\",\"referenceExterne\":\"SIM-789\",\"statut\":\"FCHEC\"}"
                .getBytes(StandardCharsets.UTF_8);

        assertThrows(SignatureWebhookInvalideException.class,
                () -> paiementService.verifierSignatureHmac(payloadAltere, signatureOriginale));
    }

    @Test
    @DisplayName("Rejet immédiat si l'en-tête X-Webhook-Signature est absent ou vide")
    void rejetEnteteAbsentOuVide() {
        byte[] payload = "{\"eventId\":\"evt-004\"}".getBytes(StandardCharsets.UTF_8);

        assertThrows(SignatureWebhookInvalideException.class,
                () -> paiementService.verifierSignatureHmac(payload, null));
        assertThrows(SignatureWebhookInvalideException.class,
                () -> paiementService.verifierSignatureHmac(payload, "   "));
        assertThrows(SignatureWebhookInvalideException.class,
                () -> paiementService.verifierSignatureHmac(payload, "sha256="));
    }
}
