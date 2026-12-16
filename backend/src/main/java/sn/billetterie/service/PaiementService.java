package sn.billetterie.service;

import java.io.IOException;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import sn.billetterie.dto.EvenementDtos.PlaceStatut;
import sn.billetterie.dto.PaiementDtos.InitiationPaiementRequest;
import sn.billetterie.dto.PaiementDtos.PaiementInitieVue;
import sn.billetterie.dto.PaiementDtos.SimulationRequest;
import sn.billetterie.dto.PaiementDtos.WebhookPayload;
import sn.billetterie.dto.PaiementDtos.WebhookResultatVue;
import sn.billetterie.entity.Billet;
import sn.billetterie.entity.Evenement;
import sn.billetterie.entity.LigneReservation;
import sn.billetterie.entity.Paiement;
import sn.billetterie.entity.Reservation;
import sn.billetterie.entity.WebhookEvent;
import sn.billetterie.enums.ActionAudit;
import sn.billetterie.enums.CanalLivraison;
import sn.billetterie.enums.ResultatAudit;
import sn.billetterie.enums.StatutBillet;
import sn.billetterie.enums.StatutPaiement;
import sn.billetterie.enums.StatutPlace;
import sn.billetterie.enums.StatutReservation;
import sn.billetterie.event.BilletsEmisEvent;
import sn.billetterie.event.PlacesModifieesEvent;
import sn.billetterie.exception.RegleMetierException;
import sn.billetterie.exception.RessourceIntrouvableException;
import sn.billetterie.exception.SignatureWebhookInvalideException;
import sn.billetterie.exception.WebhookPayloadInvalideException;
import sn.billetterie.repository.BilletRepository;
import sn.billetterie.repository.EvenementRepository;
import sn.billetterie.repository.PaiementRepository;
import sn.billetterie.repository.PlaceRepository;
import sn.billetterie.repository.ReservationRepository;
import sn.billetterie.repository.WebhookEventRepository;
import sn.billetterie.service.QrJwtService.BilletSigne;
import sn.billetterie.utils.JetonInvite;

/**
 * Paiement Mobile Money simulé (Wave / Orange Money), vérification HMAC-SHA256 en temps constant,
 * double barrière d'idempotence (Redis + PostgreSQL) et émission atomique des billets QR signés RS256.
 */
@Service
public class PaiementService {

    private static final Logger log = LoggerFactory.getLogger(PaiementService.class);
    private static final String ALGO_HMAC = "HmacSHA256";
    private static final String PREFIXE_SIGNATURE = "sha256=";
    private static final String CLE_REDIS_IDEMPOTENCE = "idempotency:webhook:";
    private static final String PREFIXE_VALEUR_REDIS = "DEJA_TRAITE:";
    private static final Duration TTL_IDEMPOTENCE = Duration.ofHours(24);
    private static final Duration VALIDITE_APRES_DEBUT = Duration.ofHours(24);

    private record ResultatTransactionWebhook(WebhookResultatVue vue, boolean reservationExpiree) {
    }

    /** Où envoyer les billets une fois le paiement confirmé. */
    public record Livraison(CanalLivraison canal, String email, String whatsapp, String nom) {
        public static Livraison parEmail(String email) {
            return new Livraison(CanalLivraison.EMAIL, email, null, null);
        }
    }

    private final PaiementRepository paiements;
    private final WebhookEventRepository webhookEvents;
    private final ReservationRepository reservations;
    private final PlaceRepository places;
    private final EvenementRepository evenements;
    private final BilletRepository billets;
    private final QrJwtService qrJwtService;
    private final StringRedisTemplate redis;
    private final ObjectMapper objectMapper;
    private final TransactionTemplate tx;
    private final ApplicationEventPublisher evenementsApplicatifs;
    private final AuditService auditService;
    private final Clock horloge;
    private final String hmacSecret;
    private final String urlPublique;

    public PaiementService(PaiementRepository paiements,
                           WebhookEventRepository webhookEvents,
                           ReservationRepository reservations,
                           PlaceRepository places,
                           EvenementRepository evenements,
                           BilletRepository billets,
                           QrJwtService qrJwtService,
                           StringRedisTemplate redis,
                           ObjectMapper objectMapper,
                           TransactionTemplate tx,
                           ApplicationEventPublisher evenementsApplicatifs,
                           AuditService auditService,
                           Clock horloge,
                           @Value("${app.webhook.hmac-secret}") String hmacSecret,
                           @Value("${app.public-url:https://localhost}") String urlPublique) {
        this.paiements = paiements;
        this.webhookEvents = webhookEvents;
        this.reservations = reservations;
        this.places = places;
        this.evenements = evenements;
        this.billets = billets;
        this.qrJwtService = qrJwtService;
        this.redis = redis;
        this.objectMapper = objectMapper;
        this.tx = tx;
        this.evenementsApplicatifs = evenementsApplicatifs;
        this.auditService = auditService;
        this.horloge = horloge;
        this.hmacSecret = hmacSecret;
        this.urlPublique = urlPublique.replaceAll("/+$", "");
    }

    // -------------------------------------------------------------------------
    // 1. Initiation du paiement (CLIENT)
    // -------------------------------------------------------------------------

    public PaiementInitieVue initier(String clientId, String clientEmail, InitiationPaiementRequest demande) {
        return initier(clientId, demande, Livraison.parEmail(clientEmail));
    }

    public PaiementInitieVue initier(String clientId, InitiationPaiementRequest demande, Livraison livraison) {
        String clientEmail = livraison.email();
        String telephoneMasque = masquerTelephone(demande.telephone());

        return tx.execute(statut -> {
            Instant maintenant = horloge.instant();
            Reservation reservation = reservations.findByIdAndClientId(demande.reservationId(), clientId)
                    .orElseThrow(() -> new RessourceIntrouvableException("Réservation introuvable"));

            StatutReservation statutEffectif = reservation.statutEffectif(maintenant);
            if (statutEffectif != StatutReservation.EN_ATTENTE) {
                if (statutEffectif == StatutReservation.EXPIREE) {
                    throw new RegleMetierException("Cette réservation a expiré");
                }
                if (statutEffectif == StatutReservation.PAYEE) {
                    throw new RegleMetierException("Cette réservation est déjà payée");
                }
                throw new RegleMetierException("Cette réservation n'est plus en attente de paiement");
            }

            Optional<Paiement> existant = paiements.findFirstByReservationIdAndStatutOrderByCreatedAtDesc(
                    reservation.getId(), StatutPaiement.INITIE);

            Paiement paiement;
            if (existant.isPresent()) {
                paiement = existant.get();
                paiement.mettreAJourInitiation(demande.operateur(), telephoneMasque, clientEmail);
            } else {
                String referenceExterne = "SIM-" + UUID.randomUUID();
                paiement = new Paiement(
                        reservation.getId(),
                        clientId,
                        clientEmail,
                        demande.operateur(),
                        telephoneMasque,
                        reservation.getMontantTotal(),
                        referenceExterne,
                        maintenant);
            }
            paiement.definirLivraison(livraison.canal(), livraison.email(), livraison.whatsapp(), livraison.nom());
            paiements.save(paiement);

            auditService.enregistrer(
                    ActionAudit.PAIEMENT_INITIE,
                    clientId,
                    null,
                    "PAIEMENT",
                    paiement.getId().toString(),
                    ResultatAudit.SUCCES,
                    "Paiement " + paiement.getOperateur() + " initié (" + paiement.getMontant() + " FCFA)",
                    "reservationId=" + reservation.getId()
                            + ", operateur=" + paiement.getOperateur()
                            + ", reference=" + paiement.getReferenceExterne()
                            + ", tel=" + telephoneMasque
                            + ", livraison=" + livraison.canal()
                            + ", email=" + clientEmail
                            + (livraison.whatsapp() != null ? ", whatsapp=" + livraison.whatsapp() : "")
                            + (livraison.nom() != null ? ", nom=" + livraison.nom() : ""));

            log.info("Paiement {} initié pour la réservation {} ({}, {})",
                    paiement.getId(), reservation.getId(), paiement.getOperateur(), paiement.getMontant());
            return new PaiementInitieVue(
                    paiement.getId(),
                    paiement.getReservationId(),
                    paiement.getOperateur(),
                    paiement.getTelephoneMasque(),
                    paiement.getMontant(),
                    paiement.getReferenceExterne(),
                    paiement.getStatut());
        });
    }

    // -------------------------------------------------------------------------
    // 2. Webhook opérateur : vérification HMAC-SHA256 + double idempotence
    // -------------------------------------------------------------------------

    public WebhookResultatVue traiterWebhook(byte[] rawBody, String signatureHeader, String idempotencyKeyHeader) {
        byte[] corps = rawBody != null ? rawBody : new byte[0];
        verifierSignatureHmac(corps, signatureHeader);

        if (corps.length == 0) {
            throw new WebhookPayloadInvalideException("Corps du webhook vide");
        }

        WebhookPayload payload;
        try {
            payload = objectMapper.readValue(corps, WebhookPayload.class);
        } catch (IOException e) {
            throw new WebhookPayloadInvalideException("Payload JSON du webhook invalide");
        }

        String idempotencyKey = determinerCleIdempotence(idempotencyKeyHeader, payload.eventId());
        String statutPayload = normaliserStatutWebhook(payload.statut());
        if (payload.paiementId() == null && (payload.referenceExterne() == null || payload.referenceExterne().isBlank())) {
            throw new WebhookPayloadInvalideException("paiementId ou referenceExterne requis");
        }

        // Barrière 1 : court-circuit rapide Redis (aucune requête SQL sur un rejeu déjà validé)
        Optional<WebhookResultatVue> dejaVuRedis = verifierIdempotenceRedis(idempotencyKey);
        if (dejaVuRedis.isPresent()) {
            log.info("Webhook {} court-circuité par Redis (DEJA_TRAITE)", idempotencyKey);
            return dejaVuRedis.get();
        }

        // Barrière 2 : transaction SQL atomique + table webhook_event
        ResultatTransactionWebhook resultat = tx.execute(
                txStatus -> executerTransactionWebhook(idempotencyKey, payload, statutPayload));

        if (resultat == null) {
            throw new IllegalStateException("Résultat transactionnel du webhook absent");
        }
        if (resultat.reservationExpiree()) {
            throw new RegleMetierException("La réservation a expiré avant la confirmation du paiement");
        }

        enregistrerIdempotenceRedis(idempotencyKey, resultat.vue().reservationId());
        return resultat.vue();
    }

    // -------------------------------------------------------------------------
    // 3. Simulateur Mobile Money (passe par le vrai pipeline HMAC + idempotence)
    // -------------------------------------------------------------------------

    public WebhookResultatVue simulerConfirmation(String clientId, UUID paiementId, SimulationRequest demande) {
        Paiement paiement = paiements.findByIdAndClientId(paiementId, clientId)
                .orElseThrow(() -> new RessourceIntrouvableException("Paiement introuvable"));

        String resultat = (demande != null && demande.resultat() != null && !demande.resultat().isBlank())
                ? demande.resultat().trim().toUpperCase(Locale.ROOT)
                : "SUCCES";
        String idempotencyKey = (demande != null && demande.idempotencyKey() != null && !demande.idempotencyKey().isBlank())
                ? demande.idempotencyKey().trim()
                : "sim-" + paiementId + "-" + UUID.randomUUID();

        WebhookPayload payload = new WebhookPayload(
                idempotencyKey,
                paiement.getId(),
                paiement.getReferenceExterne(),
                resultat);

        byte[] rawBody;
        try {
            rawBody = objectMapper.writeValueAsBytes(payload);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Impossible de sérialiser le payload du simulateur", e);
        }

        String signature = PREFIXE_SIGNATURE + calculerHmacHex(rawBody);
        return traiterWebhook(rawBody, signature, idempotencyKey);
    }

    // -------------------------------------------------------------------------
    // Traitement transactionnel interne
    // -------------------------------------------------------------------------

    private ResultatTransactionWebhook executerTransactionWebhook(String idempotencyKey,
                                                                  WebhookPayload payload,
                                                                  String statutPayload) {
        Paiement paiement = chargerPaiementVerrouille(payload);
        if (payload.paiementId() != null
                && payload.referenceExterne() != null
                && !payload.referenceExterne().isBlank()
                && !paiement.getReferenceExterne().equals(payload.referenceExterne().trim())) {
            throw new WebhookPayloadInvalideException("Incohérence entre paiementId et referenceExterne");
        }

        UUID paiementId = paiement.getId();
        UUID reservationId = paiement.getReservationId();

        if (webhookEvents.existsById(idempotencyKey)) {
            return new ResultatTransactionWebhook(
                    new WebhookResultatVue(idempotencyKey, "DEJA_TRAITE", reservationId, 0), false);
        }

        Reservation reservation = reservations.findWithLignesById(reservationId)
                .orElseThrow(() -> new RessourceIntrouvableException("Réservation introuvable"));
        Instant maintenant = horloge.instant();

        if (paiement.getStatut() == StatutPaiement.SUCCES || reservation.getStatut() == StatutReservation.PAYEE) {
            webhookEvents.save(new WebhookEvent(idempotencyKey, paiementId, "DEJA_TRAITE", maintenant));
            return new ResultatTransactionWebhook(
                    new WebhookResultatVue(idempotencyKey, "DEJA_TRAITE", reservationId, 0), false);
        }

        if ("ECHEC".equals(statutPayload)) {
            paiement.marquerEchec();
            paiements.save(paiement);
            webhookEvents.save(new WebhookEvent(idempotencyKey, paiementId, "ECHEC_PAIEMENT", maintenant));
            auditService.enregistrer(
                    ActionAudit.PAIEMENT_ECHEC,
                    paiement.getClientId(),
                    null,
                    "PAIEMENT",
                    paiementId.toString(),
                    ResultatAudit.ECHEC,
                    "Échec du paiement " + paiement.getOperateur() + " (" + paiement.getMontant() + " FCFA)",
                    "reservationId=" + reservationId
                            + ", idempotencyKey=" + idempotencyKey
                            + ", email=" + paiement.getClientEmail());
            log.info("Webhook {} : échec du paiement {} (réservation {} conservée en attente)",
                    idempotencyKey, paiementId, reservationId);
            return new ResultatTransactionWebhook(
                    new WebhookResultatVue(idempotencyKey, "ECHEC_PAIEMENT", reservationId, 0), false);
        }

        // Copie des données avant les requêtes @Modifying(clearAutomatically = true)
        UUID evenementId = reservation.getEvenementId();
        String clientId = reservation.getClientId();
        BigDecimal montantTotal = reservation.getMontantTotal();
        List<LigneReservation> lignes = List.copyOf(reservation.getLignes());

        // Si l'échéance est dépassée avant même le passage du scheduler (15s), on expire proprement
        if (reservation.statutEffectif(maintenant) == StatutReservation.EXPIREE
                && reservation.getStatut() == StatutReservation.EN_ATTENTE) {
            if (reservations.changerStatut(reservationId, StatutReservation.EN_ATTENTE, StatutReservation.EXPIREE) > 0) {
                List<UUID> liberees = places.findIdsByReservation(reservationId, StatutPlace.BLOQUEE);
                places.liberer(reservationId, StatutPlace.LIBRE, StatutPlace.BLOQUEE);
                evenementsApplicatifs.publishEvent(new PlacesModifieesEvent(evenementId,
                        liberees.stream().map(id -> new PlaceStatut(id, StatutPlace.LIBRE)).toList()));
            }
            marquerPaiementEnEchecApresClear(paiementId);
            auditService.enregistrer(
                    ActionAudit.PAIEMENT_ECHEC,
                    clientId,
                    null,
                    "PAIEMENT",
                    paiementId.toString(),
                    ResultatAudit.ECHEC,
                    "Paiement rejeté : réservation expirée avant confirmation",
                    "reservationId=" + reservationId + ", idempotencyKey=" + idempotencyKey);
            return new ResultatTransactionWebhook(null, true);
        }

        int modifiees = reservations.changerStatut(reservationId, StatutReservation.EN_ATTENTE, StatutReservation.PAYEE);
        if (modifiees == 0) {
            StatutReservation statutActuel = reservations.findById(reservationId)
                    .map(Reservation::getStatut)
                    .orElse(StatutReservation.EXPIREE);
            if (statutActuel == StatutReservation.PAYEE) {
                webhookEvents.save(new WebhookEvent(idempotencyKey, paiementId, "DEJA_TRAITE", maintenant));
                return new ResultatTransactionWebhook(
                        new WebhookResultatVue(idempotencyKey, "DEJA_TRAITE", reservationId, 0), false);
            }
            marquerPaiementEnEchecApresClear(paiementId);
            auditService.enregistrer(
                    ActionAudit.PAIEMENT_ECHEC,
                    clientId,
                    null,
                    "PAIEMENT",
                    paiementId.toString(),
                    ResultatAudit.ECHEC,
                    "Paiement rejeté : réservation non éligible (" + statutActuel + ")",
                    "reservationId=" + reservationId + ", idempotencyKey=" + idempotencyKey);
            return new ResultatTransactionWebhook(null, true);
        }

        places.marquerVendues(reservationId, StatutPlace.BLOQUEE, StatutPlace.VENDUE);
        evenementsApplicatifs.publishEvent(new PlacesModifieesEvent(evenementId,
                lignes.stream().map(l -> new PlaceStatut(l.getPlaceId(), StatutPlace.VENDUE)).toList()));

        Evenement evenement = evenements.findById(evenementId)
                .orElseThrow(() -> new RessourceIntrouvableException("Événement introuvable"));
        Instant expirationBillet = evenement.getDateDebut().plus(VALIDITE_APRES_DEBUT);

        List<Billet> billetsEmis = new ArrayList<>(lignes.size());
        for (LigneReservation ligne : lignes) {
            UUID jti = UUID.randomUUID();
            BilletSigne signe = qrJwtService.signerBillet(jti, evenementId, ligne.getPlaceId(), expirationBillet);
            billetsEmis.add(new Billet(
                    jti,
                    reservationId,
                    evenementId,
                    ligne.getPlaceId(),
                    clientId,
                    ligne.getCategorieNom(),
                    ligne.getRang(),
                    ligne.getNumero(),
                    ligne.getPrix(),
                    signe.token(),
                    signe.sha256Hex(),
                    signe.kid(),
                    StatutBillet.VALIDE,
                    expirationBillet,
                    maintenant));
        }
        billets.saveAll(billetsEmis);

        Paiement paiementMaj = paiements.findById(paiementId)
                .orElseThrow(() -> new RessourceIntrouvableException("Paiement introuvable"));
        paiementMaj.marquerSucces(maintenant, idempotencyKey);
        paiements.save(paiementMaj);

        webhookEvents.save(new WebhookEvent(idempotencyKey, paiementId, "TRAITE", maintenant));

        auditService.enregistrer(
                ActionAudit.PAIEMENT_CONFIRME,
                clientId,
                null,
                "PAIEMENT",
                paiementId.toString(),
                ResultatAudit.SUCCES,
                "Paiement confirmé (" + montantTotal + " FCFA, " + billetsEmis.size() + " billet(s) émis)",
                "reservationId=" + reservationId
                        + ", operateur=" + paiementMaj.getOperateur()
                        + ", idempotencyKey=" + idempotencyKey
                        + ", email=" + paiementMaj.getClientEmail());

        // Achat sans compte : jeton de retrait pour le lien envoyé par e-mail / WhatsApp
        String lienBillets = null;
        if (clientId.startsWith(ReservationService.PREFIXE_INVITE)) {
            String jetonRetrait = JetonInvite.generer();
            reservations.definirJetonRetrait(reservationId, JetonInvite.empreinte(jetonRetrait));
            lienBillets = urlPublique + "/commande/" + reservationId + "#t=" + jetonRetrait;
        }

        evenementsApplicatifs.publishEvent(new BilletsEmisEvent(
                paiementMaj.getCanalLivraison(),
                paiementMaj.getClientEmail(),
                paiementMaj.getWhatsappDestinataire(),
                paiementMaj.getNomAcheteur(),
                lienBillets,
                evenement.getTitre(),
                evenement.getLieu(),
                evenement.getDateDebut(),
                montantTotal,
                billetsEmis));

        log.info("Paiement {} confirmé (réservation {}) : {} billet(s) signé(s) RS256 émis",
                paiementId, reservationId, billetsEmis.size());

        return new ResultatTransactionWebhook(
                new WebhookResultatVue(idempotencyKey, "TRAITE", reservationId, billetsEmis.size()), false);
    }

    private Paiement chargerPaiementVerrouille(WebhookPayload payload) {
        if (payload.paiementId() != null) {
            return paiements.findWithLockById(payload.paiementId())
                    .orElseThrow(() -> new RessourceIntrouvableException("Paiement introuvable"));
        }
        return paiements.findWithLockByReferenceExterne(payload.referenceExterne().trim())
                .orElseThrow(() -> new RessourceIntrouvableException("Paiement introuvable"));
    }

    private void marquerPaiementEnEchecApresClear(UUID paiementId) {
        paiements.findById(paiementId).ifPresent(p -> {
            p.marquerEchec();
            paiements.save(p);
        });
    }

    // -------------------------------------------------------------------------
    // Sécurité HMAC-SHA256 & utilitaires
    // -------------------------------------------------------------------------

    public void verifierSignatureHmac(byte[] rawBody, String signatureHeader) {
        verifierSignatureHmac(rawBody, signatureHeader, this.hmacSecret);
    }

    public String calculerHmacHex(byte[] rawBody) {
        return calculerHmacHex(rawBody, this.hmacSecret);
    }

    public static void verifierSignatureHmac(byte[] rawBody, String signatureHeader, String secret) {
        if (signatureHeader == null || signatureHeader.isBlank()) {
            throw new SignatureWebhookInvalideException("En-tête X-Webhook-Signature absent");
        }
        String fournie = signatureHeader.trim();
        if (fournie.regionMatches(true, 0, PREFIXE_SIGNATURE, 0, PREFIXE_SIGNATURE.length())) {
            fournie = fournie.substring(PREFIXE_SIGNATURE.length()).trim();
        }
        if (fournie.isEmpty()) {
            throw new SignatureWebhookInvalideException("Signature HMAC vide");
        }

        String attendueHex = calculerHmacHex(rawBody != null ? rawBody : new byte[0], secret);
        byte[] octetsAttendus = attendueHex.getBytes(StandardCharsets.UTF_8);
        byte[] octetsFournis = fournie.toLowerCase(Locale.ROOT).getBytes(StandardCharsets.UTF_8);

        if (!MessageDigest.isEqual(octetsAttendus, octetsFournis)) {
            throw new SignatureWebhookInvalideException("Signature HMAC-SHA256 invalide");
        }
    }

    public static String calculerHmacHex(byte[] rawBody, String secret) {
        try {
            Mac mac = Mac.getInstance(ALGO_HMAC);
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), ALGO_HMAC));
            return HexFormat.of().formatHex(mac.doFinal(rawBody));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("Impossible de calculer la signature HMAC-SHA256", e);
        }
    }

    private Optional<WebhookResultatVue> verifierIdempotenceRedis(String idempotencyKey) {
        try {
            String valeur = redis.opsForValue().get(CLE_REDIS_IDEMPOTENCE + idempotencyKey);
            if (valeur == null) {
                return Optional.empty();
            }
            UUID reservationId = extraireUuidReservation(valeur);
            return Optional.of(new WebhookResultatVue(idempotencyKey, "DEJA_TRAITE", reservationId, 0));
        } catch (DataAccessException e) {
            log.warn("Redis indisponible pour la lecture d'idempotence ({}), repli sur PostgreSQL", e.getMessage());
            return Optional.empty();
        }
    }

    private void enregistrerIdempotenceRedis(String idempotencyKey, UUID reservationId) {
        try {
            String valeur = reservationId != null ? PREFIXE_VALEUR_REDIS + reservationId : "DEJA_TRAITE";
            redis.opsForValue().set(CLE_REDIS_IDEMPOTENCE + idempotencyKey, valeur, TTL_IDEMPOTENCE);
        } catch (DataAccessException e) {
            log.warn("Impossible d'enregistrer la clé d'idempotence dans Redis ({}) : PostgreSQL conserve la trace",
                    e.getMessage());
        }
    }

    private static UUID extraireUuidReservation(String valeur) {
        String candidat = valeur.startsWith(PREFIXE_VALEUR_REDIS)
                ? valeur.substring(PREFIXE_VALEUR_REDIS.length())
                : valeur;
        try {
            return UUID.fromString(candidat);
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private static String determinerCleIdempotence(String header, String eventId) {
        String cle = (header != null && !header.isBlank()) ? header.trim()
                : (eventId != null && !eventId.isBlank() ? eventId.trim() : null);
        if (cle == null) {
            throw new WebhookPayloadInvalideException("En-tête X-Idempotency-Key ou champ eventId requis");
        }
        if (cle.length() > 100) {
            throw new WebhookPayloadInvalideException("Clé d'idempotence trop longue (100 caractères maximum)");
        }
        return cle;
    }

    private static String normaliserStatutWebhook(String statut) {
        if (statut == null || statut.isBlank()) {
            throw new WebhookPayloadInvalideException("Champ statut du webhook requis (SUCCES ou ECHEC)");
        }
        String normalise = statut.trim().toUpperCase(Locale.ROOT);
        if (!"SUCCES".equals(normalise) && !"ECHEC".equals(normalise)) {
            throw new WebhookPayloadInvalideException("Statut webhook non reconnu : " + statut);
        }
        return normalise;
    }

    static String masquerTelephone(String telephone) {
        if (telephone == null) {
            throw new RegleMetierException("Numéro de téléphone requis");
        }
        String compact = telephone.replaceAll("[\\s-]", "");
        String chiffres = compact.startsWith("+") ? compact.substring(1) : compact;
        if (!chiffres.matches("[0-9]{8,15}")) {
            throw new RegleMetierException("Numéro de téléphone invalide (8 à 15 chiffres attendus)");
        }
        if (compact.startsWith("+221") && compact.length() >= 12) {
            return "+221 " + compact.substring(4, 6) + "***" + compact.substring(compact.length() - 2);
        }
        return chiffres.substring(0, 2) + "***" + chiffres.substring(chiffres.length() - 2);
    }
}
