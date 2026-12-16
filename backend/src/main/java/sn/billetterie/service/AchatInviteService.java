package sn.billetterie.service;

import java.time.Duration;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import sn.billetterie.dto.BilletDtos.BilletVue;
import sn.billetterie.dto.InviteDtos.CommandeInviteVue;
import sn.billetterie.dto.InviteDtos.LivraisonVue;
import sn.billetterie.dto.InviteDtos.PaiementInviteRequest;
import sn.billetterie.dto.InviteDtos.PaiementInviteVue;
import sn.billetterie.dto.PaiementDtos.InitiationPaiementRequest;
import sn.billetterie.dto.PaiementDtos.SimulationRequest;
import sn.billetterie.dto.PaiementDtos.WebhookResultatVue;
import sn.billetterie.dto.ReservationDtos.ReservationRequest;
import sn.billetterie.dto.ReservationDtos.ReservationVue;
import sn.billetterie.entity.Reservation;
import sn.billetterie.enums.CanalLivraison;
import sn.billetterie.exception.RegleMetierException;
import sn.billetterie.exception.RessourceIntrouvableException;
import sn.billetterie.exception.TropDeRequetesException;
import sn.billetterie.repository.ReservationRepository;
import sn.billetterie.service.PaiementService.Livraison;
import sn.billetterie.utils.JetonInvite;
import sn.billetterie.utils.NumeroWhatsApp;

/**
 * Achat sans compte. Le visiteur réserve, paie et reçoit ses billets sans passer par Keycloak :
 * <ul>
 *   <li>à la réservation, il reçoit un jeton secret (256 bits) ; seule son empreinte est en base ;</li>
 *   <li>chaque appel suivant présente ce jeton : sans lui, la commande est « introuvable » (404,
 *       pour ne pas révéler qu'elle existe) ;</li>
 *   <li>au paiement, il indique où recevoir ses billets : e-mail ou WhatsApp ;</li>
 *   <li>le nombre de réservations par adresse IP est limité, pour qu'un robot ne bloque pas la salle.</li>
 * </ul>
 * Le reste du parcours (anti-survente, webhook HMAC, idempotence, billets signés) est exactement
 * celui des clients connectés.
 */
@Service
public class AchatInviteService {

    private static final Logger log = LoggerFactory.getLogger(AchatInviteService.class);
    private static final String CLE_QUOTA = "quota:invite:reservation:";
    private static final Duration FENETRE_QUOTA = Duration.ofHours(1);

    private final ReservationService reservationService;
    private final PaiementService paiementService;
    private final BilletService billetService;
    private final ReservationRepository reservations;
    private final StringRedisTemplate redis;
    private final int quotaParHeure;

    public AchatInviteService(ReservationService reservationService, PaiementService paiementService,
                              BilletService billetService, ReservationRepository reservations,
                              StringRedisTemplate redis,
                              @Value("${app.invite.reservations-par-heure:10}") int quotaParHeure) {
        this.reservationService = reservationService;
        this.paiementService = paiementService;
        this.billetService = billetService;
        this.reservations = reservations;
        this.redis = redis;
        this.quotaParHeure = quotaParHeure;
    }

    public CommandeInviteVue reserver(ReservationRequest demande, String adresseIp) {
        verifierQuota(adresseIp);
        String jeton = JetonInvite.generer();
        ReservationVue vue = reservationService.reserverInvite(demande, JetonInvite.empreinte(jeton));
        return new CommandeInviteVue(vue, jeton);
    }

    public ReservationVue consulter(UUID reservationId, String jeton) {
        return reservationService.consulter(clientIdAutorise(reservationId, jeton), reservationId);
    }

    public void annuler(UUID reservationId, String jeton) {
        reservationService.annuler(clientIdAutorise(reservationId, jeton), reservationId);
    }

    public PaiementInviteVue initierPaiement(UUID reservationId, String jeton, PaiementInviteRequest demande) {
        String clientId = clientIdAutorise(reservationId, jeton);
        String nom = demande.nom() == null || demande.nom().isBlank() ? null : demande.nom().trim();

        Livraison livraison;
        String destinationMasquee;
        if (demande.canal() == CanalLivraison.WHATSAPP) {
            String numero = NumeroWhatsApp.normaliser(demande.whatsapp());
            livraison = new Livraison(CanalLivraison.WHATSAPP, null, numero, nom);
            destinationMasquee = NumeroWhatsApp.masquer(numero);
        } else {
            if (demande.email() == null || demande.email().isBlank()) {
                throw new RegleMetierException("Adresse e-mail requise pour recevoir les billets par e-mail");
            }
            String email = demande.email().trim().toLowerCase(Locale.ROOT);
            livraison = new Livraison(CanalLivraison.EMAIL, email, null, nom);
            destinationMasquee = masquerEmail(email);
        }

        var paiement = paiementService.initier(clientId,
                new InitiationPaiementRequest(reservationId, demande.operateur(), demande.telephone()), livraison);
        return new PaiementInviteVue(paiement, new LivraisonVue(livraison.canal(), destinationMasquee));
    }

    public WebhookResultatVue confirmerSimulation(UUID reservationId, String jeton, UUID paiementId,
                                                  SimulationRequest demande) {
        return paiementService.simulerConfirmation(clientIdAutorise(reservationId, jeton), paiementId, demande);
    }

    public List<BilletVue> billets(UUID reservationId, String jeton) {
        return billetService.mesBillets(clientIdAutorise(reservationId, jeton));
    }

    // -------------------------------------------------------------------------

    /** Vérifie le jeton (accès ou retrait) et renvoie l'identifiant client interne de la commande. */
    private String clientIdAutorise(UUID reservationId, String jeton) {
        Reservation r = reservations.findById(reservationId)
                .filter(Reservation::isInvite)
                .filter(x -> JetonInvite.correspond(jeton, x.getJetonAccesHash())
                        || JetonInvite.correspond(jeton, x.getJetonRetraitHash()))
                .orElseThrow(() -> new RessourceIntrouvableException("Commande introuvable"));
        return r.getClientId();
    }

    private void verifierQuota(String adresseIp) {
        String cle = CLE_QUOTA + (adresseIp == null || adresseIp.isBlank() ? "inconnue" : adresseIp);
        try {
            Long n = redis.opsForValue().increment(cle);
            if (n != null && n == 1L) {
                redis.expire(cle, FENETRE_QUOTA);
            }
            if (n != null && n > quotaParHeure) {
                log.warn("Quota de réservations sans compte dépassé pour {} ({} en 1 h)", adresseIp, n);
                throw new TropDeRequetesException(
                        "Trop de réservations depuis cette connexion. Réessayez plus tard, ou connectez-vous.");
            }
        } catch (DataAccessException e) {
            // Redis indisponible : on n'empêche pas l'achat (le blocage reste limité à 10 min et 6 places)
            log.warn("Quota invité non vérifié (Redis indisponible) : {}", e.getMessage());
        }
    }

    static String masquerEmail(String email) {
        int at = email.indexOf('@');
        if (at <= 0) {
            return "***";
        }
        String local = email.substring(0, at);
        return local.charAt(0) + "***" + (local.length() > 1 ? local.substring(local.length() - 1) : "")
                + email.substring(at);
    }
}
