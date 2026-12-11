package sn.billetterie.service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import sn.billetterie.domain.entity.Billet;
import sn.billetterie.domain.entity.Evenement;
import sn.billetterie.domain.entity.HistoriqueScan;
import sn.billetterie.domain.enums.ActionAudit;
import sn.billetterie.domain.enums.ModeSaisieScan;
import sn.billetterie.domain.enums.ResultatAudit;
import sn.billetterie.domain.enums.ResultatScan;
import sn.billetterie.domain.enums.StatutBillet;
import sn.billetterie.repository.BilletRepository;
import sn.billetterie.repository.EvenementRepository;
import sn.billetterie.repository.HistoriqueScanRepository;
import sn.billetterie.service.QrJwtService.VerificationJwtBillet;
import sn.billetterie.web.dto.BilletDtos.HistoriqueScanVue;
import sn.billetterie.web.dto.BilletDtos.ValidationBilletRequest;
import sn.billetterie.web.dto.BilletDtos.ValidationBilletResponse;

/**
 * Contrôle d'accès à l'entrée (rôle {@code CONTROLEUR}) :
 * vérification cryptographique RS256 hors-base, comparaison SHA-256 en temps constant,
 * consommation atomique anti-rejeu en base PostgreSQL et journalisation systématique des scans.
 */
@Service
public class ControleBilletService {

    private static final Logger log = LoggerFactory.getLogger(ControleBilletService.class);

    private static final String MSG_SIGNATURE_INVALIDE = "Signature cryptographique invalide ou QR falsifié";
    private static final String MSG_BILLET_AUTHENTIQUE = "Billet authentique — Entrée autorisée";
    private static final String MSG_DEJA_UTILISE = "Billet déjà scanné — Entrée refusée";
    private static final String MSG_REMBOURSE_OU_ANNULE = "Billet remboursé ou annulé — Entrée refusée";
    private static final String MSG_EXPIRE = "Billet expiré — Entrée refusée";
    private static final String MSG_INTROUVABLE = "Billet introuvable — Entrée refusée";
    private static final String MSG_FORMAT_INVALIDE = "Code billet invalide — Entrée refusée";

    private final BilletRepository billets;
    private final EvenementRepository evenements;
    private final HistoriqueScanRepository scans;
    private final QrJwtService qrJwtService;
    private final AuditService auditService;
    private final Clock horloge;

    public ControleBilletService(BilletRepository billets,
                                 EvenementRepository evenements,
                                 HistoriqueScanRepository scans,
                                 QrJwtService qrJwtService,
                                 AuditService auditService,
                                 Clock horloge) {
        this.billets = billets;
        this.evenements = evenements;
        this.scans = scans;
        this.qrJwtService = qrJwtService;
        this.auditService = auditService;
        this.horloge = horloge;
    }

    @Transactional
    public ValidationBilletResponse valider(String controleurId, ValidationBilletRequest demande) {
        ModeSaisieScan mode = demande.mode() != null ? demande.mode() : ModeSaisieScan.CAMERA;
        Instant maintenant = horloge.instant();
        String code = demande.code() != null ? demande.code().trim() : "";

        if (code.contains(".")) {
            return validerParJwtComplet(controleurId, code, mode, maintenant);
        }
        return validerParJtiSecours(controleurId, code, mode, maintenant);
    }

    @Transactional(readOnly = true)
    public List<HistoriqueScanVue> historiqueControleur(String controleurId) {
        List<HistoriqueScan> liste = scans.findTop50ByControleurIdOrderByScannedAtDesc(controleurId);
        if (liste.isEmpty()) {
            return List.of();
        }

        List<UUID> billetIds = liste.stream()
                .map(HistoriqueScan::getBilletId)
                .filter(Objects::nonNull)
                .distinct()
                .toList();
        Map<UUID, Billet> parBillet = billetIds.isEmpty()
                ? Map.of()
                : billets.findAllById(billetIds).stream()
                        .collect(Collectors.toMap(Billet::getId, Function.identity(), (a, b) -> a));

        List<UUID> evenementIds = liste.stream()
                .map(HistoriqueScan::getEvenementId)
                .filter(Objects::nonNull)
                .distinct()
                .toList();
        Map<UUID, Evenement> parEvenement = evenementIds.isEmpty()
                ? Map.of()
                : evenements.findAllById(evenementIds).stream()
                        .collect(Collectors.toMap(Evenement::getId, Function.identity(), (a, b) -> a));

        return liste.stream()
                .map(s -> {
                    Billet b = s.getBilletId() != null ? parBillet.get(s.getBilletId()) : null;
                    Evenement e = s.getEvenementId() != null ? parEvenement.get(s.getEvenementId()) : null;
                    return new HistoriqueScanVue(
                            s.getId(),
                            s.getResultat(),
                            s.getMessage(),
                            s.getJti(),
                            e != null ? e.getTitre() : null,
                            b != null ? b.getCategorieNom() : null,
                            b != null ? formaterPlace(b) : null,
                            s.getModeSaisie(),
                            s.getScannedAt());
                })
                .toList();
    }

    // -------------------------------------------------------------------------
    // Modes de validation (QR JWT complet vs saisie manuelle UUID jti)
    // -------------------------------------------------------------------------

    private ValidationBilletResponse validerParJwtComplet(String controleurId,
                                                          String jwtRaw,
                                                          ModeSaisieScan mode,
                                                          Instant maintenant) {
        VerificationJwtBillet verif = qrJwtService.verifierJwtBillet(jwtRaw);
        if (!verif.authentique()) {
            log.warn("Scan rejeté par le contrôleur {} ({}) : {}", controleurId, mode, verif.motifInvalide());
            return enregistrerEtRepondre(controleurId, null, null, null, null,
                    ResultatScan.INVALIDE, MSG_SIGNATURE_INVALIDE, maintenant, null, mode);
        }

        Optional<Billet> optBillet = billets.findByJti(verif.jti());
        if (optBillet.isEmpty()) {
            log.warn("Scan rejeté : jti {} signé mais inconnu en base", verif.jti());
            return enregistrerEtRepondre(controleurId, null, verif.jti(), verif.evenementId(),
                    chargerEvenement(verif.evenementId()),
                    ResultatScan.INVALIDE, MSG_SIGNATURE_INVALIDE, maintenant, null, mode);
        }

        Billet billet = optBillet.get();
        boolean hashConforme = egalEnTempsConstant(verif.sha256Hex(), billet.getJwtHash());
        boolean claimsConformes = verif.evenementId().equals(billet.getEvenementId())
                && verif.placeId().equals(billet.getPlaceId());
        if (!hashConforme || !claimsConformes) {
            log.warn("Discordance cryptographique sur le billet jti={} (hash={}, claims={})",
                    billet.getJti(), hashConforme, claimsConformes);
            return enregistrerEtRepondre(controleurId, billet, billet.getJti(), billet.getEvenementId(),
                    chargerEvenement(billet.getEvenementId()),
                    ResultatScan.INVALIDE, MSG_SIGNATURE_INVALIDE, maintenant, null, mode);
        }

        return consommerAtomiquementEtRepondre(controleurId, billet, verif.expire(), mode, maintenant);
    }

    private ValidationBilletResponse validerParJtiSecours(String controleurId,
                                                          String codeUuid,
                                                          ModeSaisieScan mode,
                                                          Instant maintenant) {
        UUID jti;
        try {
            jti = UUID.fromString(codeUuid);
        } catch (IllegalArgumentException e) {
            return enregistrerEtRepondre(controleurId, null, null, null, null,
                    ResultatScan.INVALIDE, MSG_FORMAT_INVALIDE, maintenant, null, mode);
        }

        Optional<Billet> optBillet = billets.findByJti(jti);
        if (optBillet.isEmpty()) {
            return enregistrerEtRepondre(controleurId, null, jti, null, null,
                    ResultatScan.INVALIDE, MSG_INTROUVABLE, maintenant, null, mode);
        }

        Billet billet = optBillet.get();
        VerificationJwtBillet verif = qrJwtService.verifierJwtBillet(billet.getJwtToken());
        String hashRecalcule = QrJwtService.sha256Hex(billet.getJwtToken());
        boolean integriteOk = verif.authentique()
                && egalEnTempsConstant(hashRecalcule, billet.getJwtHash())
                && billet.getJti().equals(verif.jti())
                && billet.getEvenementId().equals(verif.evenementId())
                && billet.getPlaceId().equals(verif.placeId());

        if (!integriteOk) {
            log.warn("Mode secours rejeté : intégrité cryptographique invalide pour jti={}", jti);
            return enregistrerEtRepondre(controleurId, billet, jti, billet.getEvenementId(),
                    chargerEvenement(billet.getEvenementId()),
                    ResultatScan.INVALIDE, MSG_SIGNATURE_INVALIDE, maintenant, null, mode);
        }

        return consommerAtomiquementEtRepondre(controleurId, billet, verif.expire(), mode, maintenant);
    }

    // -------------------------------------------------------------------------
    // Consommation atomique anti-rejeu (1 seul gagnant sous forte concurrence)
    // -------------------------------------------------------------------------

    private ValidationBilletResponse consommerAtomiquementEtRepondre(String controleurId,
                                                                     Billet billetInitial,
                                                                     boolean jwtExpire,
                                                                     ModeSaisieScan mode,
                                                                     Instant maintenant) {
        UUID jti = billetInitial.getJti();
        UUID evenementId = billetInitial.getEvenementId();
        String jwtHash = billetInitial.getJwtHash();

        int lignesModifiees = jwtExpire
                ? 0
                : billets.consommerAtomiquement(
                        jti,
                        jwtHash,
                        StatutBillet.VALIDE,
                        StatutBillet.UTILISE,
                        controleurId,
                        maintenant);

        if (lignesModifiees == 1) {
            Evenement evt = chargerEvenement(evenementId);
            log.info("Billet jti={} validé avec succès par le contrôleur {} ({})", jti, controleurId, mode);
            return enregistrerEtRepondre(controleurId, billetInitial, jti, evenementId, evt,
                    ResultatScan.VALIDE, MSG_BILLET_AUTHENTIQUE, maintenant, null, mode);
        }

        // Lecture fraîche post-concurrence grâce à clearAutomatically = true
        Billet billetFrais = billets.findByJti(jti).orElse(billetInitial);
        Evenement evt = chargerEvenement(evenementId);

        if (billetFrais.getStatut() == StatutBillet.UTILISE) {
            log.info("Tentative de rejeu détectée sur le billet jti={} par {} (premier scan à {})",
                    jti, controleurId, billetFrais.getDateScan());
            return enregistrerEtRepondre(controleurId, billetFrais, jti, evenementId, evt,
                    ResultatScan.DEJA_UTILISE, MSG_DEJA_UTILISE, maintenant, billetFrais.getDateScan(), mode);
        }

        if (billetFrais.getStatut() == StatutBillet.REMBOURSE || billetFrais.getStatut() == StatutBillet.ANNULE) {
            return enregistrerEtRepondre(controleurId, billetFrais, jti, evenementId, evt,
                    ResultatScan.INVALIDE, MSG_REMBOURSE_OU_ANNULE, maintenant, null, mode);
        }

        if (!billetFrais.getExpiresAt().isAfter(maintenant) || jwtExpire) {
            return enregistrerEtRepondre(controleurId, billetFrais, jti, evenementId, evt,
                    ResultatScan.EXPIRE, MSG_EXPIRE, maintenant, null, mode);
        }

        return enregistrerEtRepondre(controleurId, billetFrais, jti, evenementId, evt,
                ResultatScan.INVALIDE, MSG_SIGNATURE_INVALIDE, maintenant, null, mode);
    }

    private ValidationBilletResponse enregistrerEtRepondre(String controleurId,
                                                           Billet billet,
                                                           UUID jti,
                                                           UUID evenementId,
                                                           Evenement evenement,
                                                           ResultatScan resultat,
                                                           String message,
                                                           Instant scannedAt,
                                                           Instant premierScanAt,
                                                           ModeSaisieScan mode) {
        HistoriqueScan trace = new HistoriqueScan(
                controleurId,
                billet != null ? billet.getId() : null,
                jti,
                evenementId,
                resultat,
                message,
                mode,
                scannedAt);
        scans.save(trace);

        ResultatAudit resultatAudit = (resultat == ResultatScan.VALIDE)
                ? ResultatAudit.SUCCES
                : ResultatAudit.REFUSE;
        String cibleId = jti != null ? jti.toString() : (billet != null ? billet.getId().toString() : "INCONNU");
        String detailsAudit = "jti=" + (jti != null ? jti : "n/a")
                + ", mode=" + mode
                + ", resultat=" + resultat
                + (evenementId != null ? ", evenementId=" + evenementId : "")
                + (billet != null ? ", place=" + formaterPlace(billet) : "");
        auditService.enregistrer(
                ActionAudit.BILLET_SCANNE,
                controleurId,
                null,
                "BILLET",
                cibleId,
                resultatAudit,
                "Scan billet [" + resultat + "] (" + mode + ") — " + message,
                detailsAudit);

        return new ValidationBilletResponse(
                resultat == ResultatScan.VALIDE,
                resultat,
                message,
                jti,
                evenement != null ? evenement.getTitre() : null,
                evenement != null ? evenement.getLieu() : null,
                billet != null ? billet.getCategorieNom() : null,
                billet != null ? formaterPlace(billet) : null,
                scannedAt,
                premierScanAt,
                mode);
    }

    private Evenement chargerEvenement(UUID evenementId) {
        if (evenementId == null) {
            return null;
        }
        return evenements.findById(evenementId).orElse(null);
    }

    private static String formaterPlace(Billet billet) {
        return billet.getRang() + billet.getNumero();
    }

    private static boolean egalEnTempsConstant(String a, String b) {
        if (a == null || b == null) {
            return false;
        }
        return MessageDigest.isEqual(
                a.getBytes(StandardCharsets.UTF_8),
                b.getBytes(StandardCharsets.UTF_8));
    }
}
