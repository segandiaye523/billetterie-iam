package sn.billetterie.service;

import java.nio.charset.StandardCharsets;
import java.util.Base64;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class AesGcmCryptoServiceTest {

    private static final String CLE_256_BASE64 = Base64.getEncoder()
            .encodeToString("0123456789abcdef0123456789abcdef".getBytes(StandardCharsets.UTF_8));

    private static final String AUTRE_CLE_256_BASE64 = Base64.getEncoder()
            .encodeToString("fedcba9876543210fedcba9876543210".getBytes(StandardCharsets.UTF_8));

    private AesGcmCryptoService crypto;

    @BeforeEach
    void setUp() {
        crypto = new AesGcmCryptoService(CLE_256_BASE64);
    }

    @Test
    @DisplayName("Cycle complet chiffrement/déchiffrement UTF-8 avec accents et montants FCFA")
    void cycleChiffrementDechiffrementUtf8() {
        String pii = "ip=197.234.219.14, email=fatou.ndiaye@billetterie.sn, nom=Fatou Ndiaye — Événement Dakar (25 000 FCFA)";

        String chiffre = crypto.chiffrer(pii);

        assertNotNull(chiffre);
        assertTrue(chiffre.startsWith("v1:"), "Le format stocké doit être préfixé par v1:");
        assertNotEquals(pii, chiffre);
        assertEquals(pii, crypto.dechiffrer(chiffre));
    }

    @Test
    @DisplayName("Non-déterminisme sémantique : deux chiffrements du même texte produisent des chiffrés distincts (IV 12 octets aléatoire)")
    void nonDeterminismeParIvAleatoire() {
        String email = "moussa.diop@billetterie.sn";

        String chiffre1 = crypto.chiffrer(email);
        String chiffre2 = crypto.chiffrer(email);

        assertNotEquals(chiffre1, chiffre2, "Chaque appel doit utiliser un IV aléatoire unique");
        assertEquals(email, crypto.dechiffrer(chiffre1));
        assertEquals(email, crypto.dechiffrer(chiffre2));
    }

    @Test
    @DisplayName("Entrées nulles ou blanches retournent null sans lever d'erreur")
    void gestionValeursNullesOuBlanches() {
        assertNull(crypto.chiffrer(null));
        assertNull(crypto.chiffrer(""));
        assertNull(crypto.chiffrer("   "));
        assertNull(crypto.dechiffrer(null));
        assertNull(crypto.dechiffrer("  "));
    }

    @Test
    @DisplayName("Intégrité GCM : l'altération d'un seul bit du chiffré ou du tag est rejetée")
    void rejetSiUnBitDuChiffreEstAltere() {
        String chiffre = crypto.chiffrer("admin1@billetterie.sn");
        byte[] octets = Base64.getDecoder().decode(chiffre.substring("v1:".length()));

        // Inversion d'un seul bit dans le tag/ciphertext GCM
        octets[octets.length - 1] ^= 0x01;
        String chiffreAltere = "v1:" + Base64.getEncoder().encodeToString(octets);

        assertThrows(IllegalArgumentException.class, () -> crypto.dechiffrer(chiffreAltere));
    }

    @Test
    @DisplayName("Rejet si la clé de déchiffrement diffère, si le préfixe v1: manque ou si la clé ne fait pas 256 bits")
    void rejetMauvaiseCleOuFormatInvalide() {
        String chiffre = crypto.chiffrer("ibrahima.fall@billetterie.sn");
        AesGcmCryptoService autreCrypto = new AesGcmCryptoService(AUTRE_CLE_256_BASE64);

        assertThrows(IllegalArgumentException.class, () -> autreCrypto.dechiffrer(chiffre));
        assertThrows(IllegalArgumentException.class, () -> crypto.dechiffrer("v0:abcd"));

        String cle128BitsInvalide = Base64.getEncoder()
                .encodeToString("0123456789abcdef".getBytes(StandardCharsets.UTF_8));
        assertThrows(IllegalArgumentException.class, () -> new AesGcmCryptoService(cle128BitsInvalide));
    }
}
