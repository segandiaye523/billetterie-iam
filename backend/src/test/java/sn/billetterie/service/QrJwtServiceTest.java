package sn.billetterie.service;

import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.text.ParseException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import com.nimbusds.jwt.SignedJWT;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import sn.billetterie.service.QrJwtService.BilletSigne;
import sn.billetterie.service.QrJwtService.VerificationJwtBillet;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class QrJwtServiceTest {

    private static final Instant T0 = Instant.parse("2026-07-01T18:00:00Z");
    private static final String KID = "qr-key-test-2026";

    @TempDir
    Path tempDir;

    @Test
    @DisplayName("Signature RS256, persistance PEM et vérification cryptographique nominale")
    void signatureEtVerificationNominale() {
        Clock horloge = Clock.fixed(T0, ZoneOffset.UTC);
        QrJwtService service = new QrJwtService(tempDir.toString(), KID, horloge);
        service.initialiser();

        UUID jti = UUID.randomUUID();
        UUID evenementId = UUID.randomUUID();
        UUID placeId = UUID.randomUUID();
        Instant expiration = T0.plus(Duration.ofHours(6));

        BilletSigne signe = service.signerBillet(jti, evenementId, placeId, expiration);
        assertNotNull(signe.token());
        assertEquals(KID, signe.kid());

        // Rechargement depuis le disque pour prouver la persistance de la paire RSA
        QrJwtService verificateurRecharge = new QrJwtService(tempDir.toString(), KID, horloge);
        verificateurRecharge.initialiser();

        VerificationJwtBillet verif = verificateurRecharge.verifierJwtBillet(signe.token());
        assertTrue(verif.authentique());
        assertFalse(verif.expire());
        assertEquals(jti, verif.jti());
        assertEquals(evenementId, verif.evenementId());
        assertEquals(placeId, verif.placeId());
        assertEquals(signe.sha256Hex(), verif.sha256Hex());
    }

    @Test
    @DisplayName("Falsification : rejet immédiat d'une signature RS256 altérée ou d'un claim modifié")
    void rejetSignatureAltereeOuClaimModifie() {
        Clock horloge = Clock.fixed(T0, ZoneOffset.UTC);
        QrJwtService service = new QrJwtService(tempDir.toString(), KID, horloge);
        service.initialiser();

        BilletSigne signe = service.signerBillet(
                UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), T0.plus(Duration.ofHours(4)));
        String[] segments = signe.token().split("\\.");
        assertEquals(3, segments.length);

        // 1. Altération de la signature (3e segment)
        char dernier = segments[2].charAt(segments[2].length() - 2);
        char remplace = (dernier == 'A') ? 'B' : 'A';
        String signatureFalsifiee = segments[0] + "." + segments[1] + "."
                + segments[2].substring(0, segments[2].length() - 2) + remplace + segments[2].substring(segments[2].length() - 1);
        assertFalse(service.verifierJwtBillet(signatureFalsifiee).authentique());

        // 2. Modification d'un claim dans le payload (2e segment) en conservant la signature originale
        String payloadJson = new String(Base64.getUrlDecoder().decode(segments[1]), StandardCharsets.UTF_8);
        String payloadModifie = payloadJson.replaceFirst(
                "\"place_id\":\"[^\"]+\"",
                "\"place_id\":\"" + UUID.randomUUID() + "\"");
        String payloadReencode = Base64.getUrlEncoder().withoutPadding()
                .encodeToString(payloadModifie.getBytes(StandardCharsets.UTF_8));
        String jwtClaimFalsifie = segments[0] + "." + payloadReencode + "." + segments[2];

        assertFalse(service.verifierJwtBillet(jwtClaimFalsifie).authentique());
    }

    @Test
    @DisplayName("Détection déterministe d'un billet expiré via Clock.fixed")
    void detectionTokenExpireAvecClockFixed() {
        Clock horlogeEmission = Clock.fixed(T0, ZoneOffset.UTC);
        QrJwtService emetteur = new QrJwtService(tempDir.toString(), KID, horlogeEmission);
        emetteur.initialiser();

        Instant expiration = T0.plus(Duration.ofHours(2));
        BilletSigne signe = emetteur.signerBillet(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), expiration);

        Clock horlogeApresExpiration = Clock.fixed(expiration.plusSeconds(1), ZoneOffset.UTC);
        QrJwtService controleurTardif = new QrJwtService(tempDir.toString(), KID, horlogeApresExpiration);
        controleurTardif.initialiser();

        VerificationJwtBillet verif = controleurTardif.verifierJwtBillet(signe.token());
        assertTrue(verif.authentique(), "La signature RS256 reste authentique");
        assertTrue(verif.expire(), "Le billet doit être signalé comme expiré");
    }

    @Test
    @DisplayName("Minimisation RGPD : aucune PII dans les claims du JWT et génération d'image PNG ZXing valide")
    void absenceTotaleDePiiEtGenerationPngZxing() throws ParseException {
        Clock horloge = Clock.fixed(T0, ZoneOffset.UTC);
        QrJwtService service = new QrJwtService(tempDir.toString(), KID, horloge);
        service.initialiser();

        BilletSigne signe = service.signerBillet(
                UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), T0.plus(Duration.ofHours(5)));

        Map<String, Object> claims = SignedJWT.parse(signe.token()).getJWTClaimsSet().getClaims();
        assertEquals(Set.of("jti", "event_id", "place_id", "exp", "iat"), claims.keySet(),
                "Le QR JWT ne doit contenir strictement aucune donnée personnelle (email, nom, sub, téléphone)");

        byte[] png = service.genererQrPng(signe.token());
        assertNotNull(png);
        assertTrue(png.length > 200, "L'image PNG générée par ZXing ne doit pas être vide");
        // Signature magique PNG : 89 50 4E 47
        assertEquals((byte) 0x89, png[0]);
        assertEquals((byte) 0x50, png[1]);
        assertEquals((byte) 0x4E, png[2]);
        assertEquals((byte) 0x47, png[3]);

        assertTrue(service.genererQrDataUrl(signe.token()).startsWith("data:image/png;base64,"));
    }
}
