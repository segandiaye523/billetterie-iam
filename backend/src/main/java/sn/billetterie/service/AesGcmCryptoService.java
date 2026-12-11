package sn.billetterie.service;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Base64;

import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/**
 * Chiffrement authentifié AES-256-GCM des données à caractère personnel (PII) et détails d'audit.
 * <p>Format stocké : {@code "v1:" + Base64(iv_12_octets || ciphertext || tag_128_bits)}.</p>
 */
@Service
public class AesGcmCryptoService {

    private static final String TRANSFORMATION = "AES/GCM/NoPadding";
    private static final String ALGORITHME_CLE = "AES";
    private static final String PREFIXE_VERSION = "v1:";
    private static final int TAILLE_CLE_OCTETS = 32; // 256 bits
    private static final int TAILLE_IV_OCTETS = 12;  // 96 bits recommandés par le NIST SP 800-38D
    private static final int TAILLE_TAG_BITS = 128;
    private static final int TAILLE_TAG_OCTETS = TAILLE_TAG_BITS / 8;

    private final SecretKey cleSecrete;
    private final SecureRandom aleatoire = new SecureRandom();

    public AesGcmCryptoService(@Value("${app.pii.aes-key-base64}") String cleBase64) {
        if (cleBase64 == null || cleBase64.isBlank()) {
            throw new IllegalArgumentException("La clé AES-256 Base64 (app.pii.aes-key-base64) est obligatoire");
        }
        byte[] octetsCle;
        try {
            octetsCle = Base64.getDecoder().decode(cleBase64.trim());
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("Clé AES-256 Base64 mal formée", e);
        }
        if (octetsCle.length != TAILLE_CLE_OCTETS) {
            throw new IllegalArgumentException(
                    "La clé AES-256 doit faire exactement 32 octets (256 bits), reçu : " + octetsCle.length);
        }
        this.cleSecrete = new SecretKeySpec(octetsCle, ALGORITHME_CLE);
    }

    /**
     * Chiffre une chaîne UTF-8 en AES-256-GCM avec un vecteur d'initialisation aléatoire neuf de 12 octets.
     * Retourne {@code null} si l'entrée est {@code null} ou blanche.
     */
    public String chiffrer(String clair) {
        if (clair == null || clair.isBlank()) {
            return null;
        }
        byte[] iv = new byte[TAILLE_IV_OCTETS];
        aleatoire.nextBytes(iv);
        try {
            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.ENCRYPT_MODE, cleSecrete, new GCMParameterSpec(TAILLE_TAG_BITS, iv));
            byte[] chiffreAvecTag = cipher.doFinal(clair.getBytes(StandardCharsets.UTF_8));

            byte[] combine = ByteBuffer.allocate(iv.length + chiffreAvecTag.length)
                    .put(iv)
                    .put(chiffreAvecTag)
                    .array();
            return PREFIXE_VERSION + Base64.getEncoder().encodeToString(combine);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("Impossible de chiffrer les données en AES-256-GCM", e);
        }
    }

    /**
     * Déchiffre et vérifie le tag d'authenticité GCM d'une valeur préfixée {@code v1:}.
     * Lève {@link IllegalArgumentException} si le format ou le tag d'intégrité est invalide.
     */
    public String dechiffrer(String chiffre) {
        if (chiffre == null || chiffre.isBlank()) {
            return null;
        }
        if (!chiffre.startsWith(PREFIXE_VERSION)) {
            throw new IllegalArgumentException("Format chiffré non supporté (préfixe v1: attendu)");
        }
        byte[] combine = Base64.getDecoder().decode(chiffre.substring(PREFIXE_VERSION.length()));
        if (combine.length <= TAILLE_IV_OCTETS + TAILLE_TAG_OCTETS) {
            throw new IllegalArgumentException("Charge utile AES-256-GCM tronquée ou invalide");
        }
        byte[] iv = Arrays.copyOfRange(combine, 0, TAILLE_IV_OCTETS);
        byte[] chiffreAvecTag = Arrays.copyOfRange(combine, TAILLE_IV_OCTETS, combine.length);
        try {
            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.DECRYPT_MODE, cleSecrete, new GCMParameterSpec(TAILLE_TAG_BITS, iv));
            byte[] clair = cipher.doFinal(chiffreAvecTag);
            return new String(clair, StandardCharsets.UTF_8);
        } catch (GeneralSecurityException e) {
            throw new IllegalArgumentException("Intégrité AES-256-GCM compromise ou clé invalide", e);
        }
    }
}
