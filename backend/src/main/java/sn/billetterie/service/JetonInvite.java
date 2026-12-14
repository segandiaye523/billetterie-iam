package sn.billetterie.service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;

/**
 * Jetons d'accès des achats sans compte : 256 bits aléatoires (SecureRandom), transmis au
 * client en Base64URL. Seule l'empreinte SHA-256 est stockée : une fuite de la base ne
 * permet pas de récupérer les billets.
 */
public final class JetonInvite {

    private static final SecureRandom ALEA = new SecureRandom();
    private static final int OCTETS = 32;

    private JetonInvite() {
    }

    public static String generer() {
        byte[] octets = new byte[OCTETS];
        ALEA.nextBytes(octets);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(octets);
    }

    public static String empreinte(String jeton) {
        try {
            byte[] h = MessageDigest.getInstance("SHA-256").digest(jeton.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(h);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 indisponible", e);
        }
    }

    /** Comparaison en temps constant ; faux si l'un des deux est absent ou mal formé. */
    public static boolean correspond(String jeton, String empreinteAttendue) {
        if (jeton == null || empreinteAttendue == null || jeton.length() < 40 || jeton.length() > 64) {
            return false;
        }
        return MessageDigest.isEqual(
                empreinte(jeton).getBytes(StandardCharsets.US_ASCII),
                empreinteAttendue.getBytes(StandardCharsets.US_ASCII));
    }
}
