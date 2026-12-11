package sn.billetterie.service;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.interfaces.RSAPrivateKey;
import java.security.interfaces.RSAPublicKey;
import java.security.spec.PKCS8EncodedKeySpec;
import java.security.spec.X509EncodedKeySpec;
import java.text.ParseException;
import java.time.Clock;
import java.time.Instant;
import java.util.Base64;
import java.util.Collections;
import java.util.Date;
import java.util.HexFormat;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Stream;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.EncodeHintType;
import com.google.zxing.WriterException;
import com.google.zxing.client.j2se.MatrixToImageWriter;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.qrcode.QRCodeWriter;
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel;
import com.nimbusds.jose.JOSEException;
import com.nimbusds.jose.JOSEObjectType;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.RSASSASigner;
import com.nimbusds.jose.crypto.RSASSAVerifier;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/**
 * Signature asymétrique RS256 des billets QR et génération d'image PNG (ZXing).
 * <p>Le payload JWT ne contient aucune donnée personnelle (uniquement {@code jti},
 * {@code event_id}, {@code place_id}, {@code exp}, {@code iat}).</p>
 */
@Service
public class QrJwtService {

    private static final Logger log = LoggerFactory.getLogger(QrJwtService.class);
    private static final int TAILLE_QR_PX = 280;
    private static final String SUFFIXE_PUBLIC_PEM = "-public.pem";
    private static final String SUFFIXE_PRIVATE_PEM = "-private.pem";

    public record BilletSigne(String token, String sha256Hex, String kid) {
    }

    public record VerificationJwtBillet(
            boolean authentique,
            boolean expire,
            UUID jti,
            UUID evenementId,
            UUID placeId,
            Instant expiresAt,
            String sha256Hex,
            String kid,
            String motifInvalide) {

        public static VerificationJwtBillet invalide(String motif) {
            return new VerificationJwtBillet(false, false, null, null, null, null, null, null, motif);
        }
    }

    private final Path keysDir;
    private final String activeKid;
    private final Clock horloge;
    private final Map<String, RSAPublicKey> clesPubliques = new ConcurrentHashMap<>();
    private volatile RSAPrivateKey clePriveeActive;

    public QrJwtService(@Value("${app.qr.keys-dir:/app/keys}") String keysDir,
                        @Value("${app.qr.active-kid:qr-key-2026-01}") String activeKid,
                        Clock horloge) {
        this.keysDir = Path.of(keysDir);
        this.activeKid = activeKid;
        this.horloge = horloge;
    }

    @PostConstruct
    public void initialiser() {
        Path fichierPrive = keysDir.resolve(activeKid + SUFFIXE_PRIVATE_PEM);
        Path fichierPublic = keysDir.resolve(activeKid + SUFFIXE_PUBLIC_PEM);

        if (Files.isRegularFile(fichierPrive) && Files.isRegularFile(fichierPublic)) {
            try {
                this.clePriveeActive = lireClePrivee(Files.readString(fichierPrive, StandardCharsets.UTF_8));
                RSAPublicKey clePublique = lireClePublique(Files.readString(fichierPublic, StandardCharsets.UTF_8));
                this.clesPubliques.put(activeKid, clePublique);
                chargerClesPubliquesSupplementaires();
                log.info("Clés RSA QR chargées depuis {} (kid actif={})", keysDir, activeKid);
                return;
            } catch (IOException | GeneralSecurityException e) {
                log.warn("Lecture des clés RSA QR dans {} impossible ({}), régénération d'une paire RSA-2048",
                        keysDir, e.getMessage());
            }
        }

        KeyPair paire = genererPaireRsa2048();
        this.clePriveeActive = (RSAPrivateKey) paire.getPrivate();
        RSAPublicKey clePublique = (RSAPublicKey) paire.getPublic();
        this.clesPubliques.put(activeKid, clePublique);

        try {
            Files.createDirectories(keysDir);
            Files.writeString(fichierPrive, encoderPem("PRIVATE KEY", clePriveeActive.getEncoded()), StandardCharsets.UTF_8);
            Files.writeString(fichierPublic, encoderPem("PUBLIC KEY", clePublique.getEncoded()), StandardCharsets.UTF_8);
            chargerClesPubliquesSupplementaires();
            log.info("Paire RSA-2048 générée et enregistrée dans {} (kid={})", keysDir, activeKid);
        } catch (IOException | SecurityException e) {
            log.warn("Dossier de clés {} inaccessible en écriture ({}), repli sur la paire RSA-2048 en mémoire (kid={})",
                    keysDir, e.getMessage(), activeKid);
        }
    }

    public BilletSigne signerBillet(UUID jti, UUID evenementId, UUID placeId, Instant expiresAt) {
        if (clePriveeActive == null) {
            initialiser();
        }
        Instant maintenant = horloge.instant();
        JWSHeader header = new JWSHeader.Builder(JWSAlgorithm.RS256)
                .keyID(activeKid)
                .type(JOSEObjectType.JWT)
                .build();

        JWTClaimsSet claims = new JWTClaimsSet.Builder()
                .jwtID(jti.toString())
                .claim("event_id", evenementId.toString())
                .claim("place_id", placeId.toString())
                .expirationTime(Date.from(expiresAt))
                .issueTime(Date.from(maintenant))
                .build();

        SignedJWT signedJwt = new SignedJWT(header, claims);
        try {
            signedJwt.sign(new RSASSASigner(clePriveeActive));
        } catch (JOSEException e) {
            throw new IllegalStateException("Impossible de signer le billet JWT RS256", e);
        }

        String token = signedJwt.serialize();
        return new BilletSigne(token, sha256Hex(token), activeKid);
    }

    /**
     * Vérifie hors-base l'authenticité cryptographique RS256 d'un JWT de billet
     * à l'aide de la clé publique identifiée par l'en-tête {@code kid}.
     */
    public VerificationJwtBillet verifierJwtBillet(String jwtRaw) {
        if (jwtRaw == null || jwtRaw.isBlank()) {
            return VerificationJwtBillet.invalide("Jeton JWT vide");
        }
        if (clePriveeActive == null && clesPubliques.isEmpty()) {
            initialiser();
        }
        try {
            SignedJWT signedJwt = SignedJWT.parse(jwtRaw);
            JWSHeader header = signedJwt.getHeader();
            if (!JWSAlgorithm.RS256.equals(header.getAlgorithm())) {
                return VerificationJwtBillet.invalide("Algorithme JWS refusé : seul RS256 est autorisé");
            }
            String kid = header.getKeyID();
            if (kid == null || kid.isBlank()) {
                return VerificationJwtBillet.invalide("En-tête kid absent");
            }
            Optional<RSAPublicKey> clePublique = clePublique(kid);
            if (clePublique.isEmpty()) {
                return VerificationJwtBillet.invalide("Clé de signature inconnue : " + kid);
            }
            if (!signedJwt.verify(new RSASSAVerifier(clePublique.get()))) {
                return VerificationJwtBillet.invalide("Signature RS256 invalide");
            }

            JWTClaimsSet claims = signedJwt.getJWTClaimsSet();
            String jtiBrut = claims.getJWTID();
            String eventBrut = claims.getStringClaim("event_id");
            String placeBrut = claims.getStringClaim("place_id");
            Date expDate = claims.getExpirationTime();
            if (jtiBrut == null || eventBrut == null || placeBrut == null || expDate == null) {
                return VerificationJwtBillet.invalide("Claims obligatoires du billet incomplets");
            }

            UUID jti = UUID.fromString(jtiBrut);
            UUID evenementId = UUID.fromString(eventBrut);
            UUID placeId = UUID.fromString(placeBrut);
            Instant expiresAt = expDate.toInstant();
            boolean expire = !expiresAt.isAfter(horloge.instant());

            return new VerificationJwtBillet(
                    true,
                    expire,
                    jti,
                    evenementId,
                    placeId,
                    expiresAt,
                    sha256Hex(jwtRaw),
                    kid,
                    null);
        } catch (ParseException | JOSEException | IllegalArgumentException e) {
            return VerificationJwtBillet.invalide("Format ou signature JWT invalide");
        }
    }

    public byte[] genererQrPng(String contenu) {
        Map<EncodeHintType, Object> hints = Map.of(
                EncodeHintType.ERROR_CORRECTION, ErrorCorrectionLevel.M,
                EncodeHintType.MARGIN, 1,
                EncodeHintType.CHARACTER_SET, StandardCharsets.UTF_8.name());
        try {
            BitMatrix matrice = new QRCodeWriter().encode(
                    contenu, BarcodeFormat.QR_CODE, TAILLE_QR_PX, TAILLE_QR_PX, hints);
            ByteArrayOutputStream flux = new ByteArrayOutputStream(2048);
            MatrixToImageWriter.writeToStream(matrice, "PNG", flux);
            return flux.toByteArray();
        } catch (WriterException | IOException e) {
            throw new IllegalStateException("Impossible de générer l'image QR PNG", e);
        }
    }

    public String genererQrDataUrl(String contenu) {
        return "data:image/png;base64," + Base64.getEncoder().encodeToString(genererQrPng(contenu));
    }

    public String getActiveKid() {
        return activeKid;
    }

    public Optional<RSAPublicKey> clePublique(String kid) {
        return Optional.ofNullable(clesPubliques.get(kid));
    }

    public Map<String, RSAPublicKey> clesPubliques() {
        return Collections.unmodifiableMap(clesPubliques);
    }

    public static String sha256Hex(String texte) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(texte.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("Algorithme SHA-256 indisponible", e);
        }
    }

    private void chargerClesPubliquesSupplementaires() {
        if (!Files.isDirectory(keysDir)) {
            return;
        }
        try (Stream<Path> fichiers = Files.list(keysDir)) {
            fichiers.filter(Files::isRegularFile)
                    .filter(p -> p.getFileName().toString().endsWith(SUFFIXE_PUBLIC_PEM))
                    .forEach(p -> {
                        String nom = p.getFileName().toString();
                        String kid = nom.substring(0, nom.length() - SUFFIXE_PUBLIC_PEM.length());
                        if (!clesPubliques.containsKey(kid)) {
                            try {
                                clesPubliques.put(kid, lireClePublique(Files.readString(p, StandardCharsets.UTF_8)));
                            } catch (IOException | GeneralSecurityException e) {
                                log.warn("Clé publique {} ignorée : {}", p, e.getMessage());
                            }
                        }
                    });
        } catch (IOException e) {
            log.debug("Scan des clés publiques supplémentaires ignoré : {}", e.getMessage());
        }
    }

    private static KeyPair genererPaireRsa2048() {
        try {
            KeyPairGenerator generateur = KeyPairGenerator.getInstance("RSA");
            generateur.initialize(2048);
            return generateur.generateKeyPair();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("Algorithme RSA indisponible", e);
        }
    }

    private static String encoderPem(String type, byte[] der) {
        String base64 = Base64.getMimeEncoder(64, "\n".getBytes(StandardCharsets.US_ASCII)).encodeToString(der);
        return "-----BEGIN " + type + "-----\n" + base64 + "\n-----END " + type + "-----\n";
    }

    private static RSAPrivateKey lireClePrivee(String pem) throws GeneralSecurityException {
        byte[] der = decoderPem(pem, "PRIVATE KEY");
        return (RSAPrivateKey) KeyFactory.getInstance("RSA").generatePrivate(new PKCS8EncodedKeySpec(der));
    }

    private static RSAPublicKey lireClePublique(String pem) throws GeneralSecurityException {
        byte[] der = decoderPem(pem, "PUBLIC KEY");
        return (RSAPublicKey) KeyFactory.getInstance("RSA").generatePublic(new X509EncodedKeySpec(der));
    }

    private static byte[] decoderPem(String pem, String type) {
        String nettoye = pem
                .replace("-----BEGIN " + type + "-----", "")
                .replace("-----END " + type + "-----", "")
                .replaceAll("\\s+", "");
        return Base64.getDecoder().decode(nettoye);
    }
}
