package sn.billetterie.service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import sn.billetterie.domain.entity.JournalAudit;
import sn.billetterie.domain.entity.Utilisateur;
import sn.billetterie.domain.enums.ActionAudit;
import sn.billetterie.domain.enums.ResultatAudit;
import sn.billetterie.repository.JournalAuditRepository;
import sn.billetterie.repository.UtilisateurRepository;
import sn.billetterie.web.dto.AuditDtos.AuditEntryVue;
import sn.billetterie.web.exception.RegleMetierException;

/**
 * Journalisation immuable des actions sensibles (F20) et synchronisation du référentiel {@link Utilisateur}
 * avec chiffrement systématique AES-256-GCM des données personnelles (PII, IP, e-mail).
 */
@Service
public class AuditService {

    private static final Logger log = LoggerFactory.getLogger(AuditService.class);
    private static final String PREFIXE_REDIS_CONNEXION = "audit:login:";
    private static final Duration TTL_DEDUP_CONNEXION = Duration.ofMinutes(30);
    private static final int TAILLE_MAX_CACHE_MEMOIRE = 2_000;

    private final JournalAuditRepository audits;
    private final UtilisateurRepository utilisateurs;
    private final AesGcmCryptoService crypto;
    private final StringRedisTemplate redis;
    private final TransactionTemplate txRequiresNew;
    private final Clock horloge;
    private final Map<String, Instant> dedupConnexionRepli = new ConcurrentHashMap<>();

    public AuditService(JournalAuditRepository audits,
                        UtilisateurRepository utilisateurs,
                        AesGcmCryptoService crypto,
                        StringRedisTemplate redis,
                        PlatformTransactionManager transactionManager,
                        Clock horloge) {
        this.audits = audits;
        this.utilisateurs = utilisateurs;
        this.crypto = crypto;
        this.redis = redis;
        this.horloge = horloge;

        TransactionTemplate tpl = new TransactionTemplate(transactionManager);
        tpl.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.txRequiresNew = tpl;
    }

    /**
     * Enregistre une trace d'audit dans une transaction indépendante ({@code REQUIRES_NEW}) :
     * les refus et échecs métier restent persistés même en cas de rollback appelant,
     * et une anomalie d'audit ne fait jamais échouer l'opération métier principale.
     */
    public void enregistrer(ActionAudit action,
                            String acteurId,
                            String acteurUsername,
                            String cibleType,
                            String cibleId,
                            ResultatAudit resultat,
                            String resume,
                            String detailsSensibles) {
        try {
            txRequiresNew.executeWithoutResult(status -> {
                Instant maintenant = horloge.instant();
                String usernameResolu = normaliserUsername(acteurId, acteurUsername);
                String detailsChiffres = crypto.chiffrer(detailsSensibles);

                JournalAudit entree = new JournalAudit(
                        action,
                        tronquer(acteurId, 64),
                        tronquer(usernameResolu, 120),
                        tronquer(cibleType != null && !cibleType.isBlank() ? cibleType : "SYSTEME", 40),
                        tronquer(cibleId, 100),
                        resultat != null ? resultat : ResultatAudit.SUCCES,
                        tronquer(resume != null && !resume.isBlank() ? resume : action.name(), 300),
                        detailsChiffres,
                        maintenant);
                audits.save(entree);
            });
        } catch (Exception e) {
            log.error("Impossible d'enregistrer la trace d'audit {} (cible={}/{}) : {}",
                    action, cibleType, cibleId, e.getMessage());
        }
    }

    /**
     * Synchronise l'entité {@link Utilisateur} (PII chiffrées en AES-256-GCM) et journalise
     * la première connexion de chaque session OIDC Keycloak (déduplication Redis {@code sid} / {@code sub}).
     */
    public void enregistrerConnexionEtSynchroniserProfil(Jwt jwt, List<String> roles, String ipSource) {
        if (jwt == null || jwt.getSubject() == null) {
            return;
        }
        String sub = jwt.getSubject();
        String username = jwt.getClaimAsString("preferred_username");
        if (username == null || username.isBlank()) {
            username = sub;
        }
        String email = jwt.getClaimAsString("email");
        String nomComplet = jwt.getClaimAsString("name");
        String sid = jwt.getClaimAsString("sid");
        List<String> rolesSurs = roles != null ? roles : List.of();
        String rolesSnapshot = tronquer(rolesSurs.isEmpty() ? "AUCUN" : String.join(",", rolesSurs), 120);

        String usernameFinal = tronquer(username, 120);
        try {
            txRequiresNew.executeWithoutResult(status -> {
                Instant maintenant = horloge.instant();
                String emailChiffre = crypto.chiffrer(email);
                String nomChiffre = crypto.chiffrer(nomComplet);

                Utilisateur existant = utilisateurs.findById(sub).orElse(null);
                if (existant != null) {
                    existant.synchroniser(usernameFinal, emailChiffre, nomChiffre, rolesSnapshot, maintenant);
                    utilisateurs.save(existant);
                } else {
                    utilisateurs.save(new Utilisateur(
                            tronquer(sub, 64),
                            usernameFinal,
                            emailChiffre,
                            nomChiffre,
                            rolesSnapshot,
                            maintenant));
                }
            });
        } catch (Exception e) {
            log.warn("Synchronisation du profil local Utilisateur {} ignorée : {}", sub, e.getMessage());
        }

        String cleSession = (sid != null && !sid.isBlank()) ? sid.trim() : sub;
        if (estPremiereRequeteDeLaSession(cleSession)) {
            String ip = (ipSource != null && !ipSource.isBlank()) ? ipSource.trim() : "inconnue";
            String details = "ip=" + ip
                    + ", email=" + (email != null ? email : "n/a")
                    + ", roles=" + rolesSurs;
            enregistrer(
                    ActionAudit.CONNEXION,
                    sub,
                    usernameFinal,
                    "SESSION",
                    cleSession,
                    ResultatAudit.SUCCES,
                    "Connexion SSO Keycloak établie (" + usernameFinal + ")",
                    details);
        }
    }

    /**
     * Consultation filtrée du journal d'audit par un administrateur, avec déchiffrement AES-256-GCM à la volée.
     */
    @Transactional(readOnly = true)
    public List<AuditEntryVue> consulter(String actionBrute, String resultatBrut, String q, int limit) {
        int taille = Math.max(1, Math.min(limit, 500));

        boolean filtrerAction = actionBrute != null && !actionBrute.isBlank() && !"TOUS".equalsIgnoreCase(actionBrute.trim());
        ActionAudit action = ActionAudit.CONNEXION;
        if (filtrerAction) {
            try {
                action = ActionAudit.valueOf(actionBrute.trim().toUpperCase(Locale.ROOT));
            } catch (IllegalArgumentException e) {
                throw new RegleMetierException("Action d'audit inconnue : " + actionBrute);
            }
        }

        boolean filtrerResultat = resultatBrut != null && !resultatBrut.isBlank() && !"TOUS".equalsIgnoreCase(resultatBrut.trim());
        ResultatAudit resultat = ResultatAudit.SUCCES;
        if (filtrerResultat) {
            try {
                resultat = ResultatAudit.valueOf(resultatBrut.trim().toUpperCase(Locale.ROOT));
            } catch (IllegalArgumentException e) {
                throw new RegleMetierException("Résultat d'audit inconnu : " + resultatBrut);
            }
        }

        boolean filtrerTexte = q != null && !q.isBlank();
        String motif = filtrerTexte ? "%" + q.trim().toLowerCase(Locale.ROOT) + "%" : "%";

        return audits.rechercher(
                        filtrerAction,
                        action,
                        filtrerResultat,
                        resultat,
                        filtrerTexte,
                        motif,
                        PageRequest.of(0, taille))
                .stream()
                .map(this::versVue)
                .toList();
    }

    private AuditEntryVue versVue(JournalAudit j) {
        String brut = j.getDetailsChiffres();
        boolean chiffreEnBase = brut != null && brut.startsWith("v1:");
        String dechiffre = null;
        if (brut != null && !brut.isBlank()) {
            try {
                dechiffre = crypto.dechiffrer(brut);
            } catch (IllegalArgumentException e) {
                log.warn("Échec de déchiffrement sur l'entrée d'audit {} : {}", j.getId(), e.getMessage());
                dechiffre = "[Données chiffrées non déchiffrables]";
            }
        }
        return new AuditEntryVue(
                j.getId(),
                j.getAction().name(),
                j.getActeurId(),
                j.getActeurUsername(),
                j.getCibleType(),
                j.getCibleId(),
                j.getResultat().name(),
                j.getResume(),
                dechiffre,
                chiffreEnBase,
                j.getCreatedAt());
    }

    private String normaliserUsername(String acteurId, String acteurUsername) {
        if (acteurUsername != null && !acteurUsername.isBlank()) {
            return acteurUsername.trim();
        }
        if (acteurId == null || acteurId.isBlank()) {
            return null;
        }
        return utilisateurs.findById(acteurId)
                .map(Utilisateur::getUsername)
                .orElse(null);
    }

    private boolean estPremiereRequeteDeLaSession(String cleSession) {
        String cleRedis = PREFIXE_REDIS_CONNEXION + cleSession;
        try {
            Boolean acquis = redis.opsForValue().setIfAbsent(cleRedis, "1", TTL_DEDUP_CONNEXION);
            return Boolean.TRUE.equals(acquis);
        } catch (RuntimeException e) {
            log.debug("Redis indisponible pour la déduplication d'audit CONNEXION ({}), repli mémoire", e.getMessage());
            Instant maintenant = horloge.instant();
            if (dedupConnexionRepli.size() > TAILLE_MAX_CACHE_MEMOIRE) {
                dedupConnexionRepli.entrySet().removeIf(en -> !en.getValue().isAfter(maintenant));
            }
            Instant expirationExistante = dedupConnexionRepli.get(cleSession);
            if (expirationExistante != null && expirationExistante.isAfter(maintenant)) {
                return false;
            }
            dedupConnexionRepli.put(cleSession, maintenant.plus(TTL_DEDUP_CONNEXION));
            return true;
        }
    }

    private static String tronquer(String texte, int max) {
        if (texte == null) {
            return null;
        }
        return texte.length() <= max ? texte : texte.substring(0, max);
    }
}
