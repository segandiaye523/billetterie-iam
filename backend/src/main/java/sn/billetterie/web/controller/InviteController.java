package sn.billetterie.web.controller;

import java.util.List;
import java.util.UUID;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import sn.billetterie.service.AchatInviteService;
import sn.billetterie.web.dto.BilletDtos.BilletVue;
import sn.billetterie.web.dto.InviteDtos.CommandeInviteVue;
import sn.billetterie.web.dto.InviteDtos.PaiementInviteRequest;
import sn.billetterie.web.dto.InviteDtos.PaiementInviteVue;
import sn.billetterie.web.dto.PaiementDtos.SimulationRequest;
import sn.billetterie.web.dto.PaiementDtos.WebhookResultatVue;
import sn.billetterie.web.dto.ReservationDtos.ReservationRequest;
import sn.billetterie.web.dto.ReservationDtos.ReservationVue;

/**
 * Achat sans compte. Pas de JWT : chaque appel sur une commande présente le jeton secret
 * reçu à la réservation (ou celui du lien de retrait) dans l'en-tête {@value #EN_TETE_JETON}.
 */
@RestController
@RequestMapping("/api/invite")
@Tag(name = "Achat sans compte", description = "Réservation, paiement et billets d'un visiteur non connecté (accès par jeton)")
public class InviteController {

    static final String EN_TETE_JETON = "X-Jeton-Commande";

    private final AchatInviteService service;

    public InviteController(AchatInviteService service) {
        this.service = service;
    }

    @PostMapping("/reservations")
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Bloquer 1 à 6 places sans compte (10 min) ; renvoie le jeton d'accès à la commande")
    public CommandeInviteVue reserver(@Valid @RequestBody ReservationRequest demande, HttpServletRequest requete) {
        return service.reserver(demande, adresseIp(requete));
    }

    @GetMapping("/reservations/{id}")
    @Operation(summary = "Consulter sa commande")
    public ReservationVue consulter(@PathVariable UUID id,
                                    @RequestHeader(value = EN_TETE_JETON, required = false) String jeton) {
        return service.consulter(id, jeton);
    }

    @DeleteMapping("/reservations/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(summary = "Annuler sa commande en attente et libérer les places")
    public void annuler(@PathVariable UUID id,
                        @RequestHeader(value = EN_TETE_JETON, required = false) String jeton) {
        service.annuler(id, jeton);
    }

    @PostMapping("/reservations/{id}/paiement")
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Initier le paiement Mobile Money et choisir la livraison des billets (e-mail ou WhatsApp)")
    public PaiementInviteVue payer(@PathVariable UUID id,
                                   @RequestHeader(value = EN_TETE_JETON, required = false) String jeton,
                                   @Valid @RequestBody PaiementInviteRequest demande) {
        return service.initierPaiement(id, jeton, demande);
    }

    @PostMapping("/reservations/{id}/paiement/{paiementId}/simuler")
    @Operation(summary = "Simulateur Mobile Money : confirmer ou refuser (même pipeline HMAC que le webhook)")
    public WebhookResultatVue simuler(@PathVariable UUID id, @PathVariable UUID paiementId,
                                      @RequestHeader(value = EN_TETE_JETON, required = false) String jeton,
                                      @RequestBody(required = false) SimulationRequest demande) {
        return service.confirmerSimulation(id, jeton, paiementId, demande);
    }

    @GetMapping("/reservations/{id}/billets")
    @Operation(summary = "Récupérer ses billets QR (jeton d'accès ou lien reçu par e-mail / WhatsApp)")
    public List<BilletVue> billets(@PathVariable UUID id,
                                   @RequestHeader(value = EN_TETE_JETON, required = false) String jeton) {
        return service.billets(id, jeton);
    }

    /** IP réelle posée par Nginx (X-Real-IP = $remote_addr), non falsifiable par le client. */
    private static String adresseIp(HttpServletRequest requete) {
        String ip = requete.getHeader("X-Real-IP");
        return ip != null && !ip.isBlank() ? ip.trim() : requete.getRemoteAddr();
    }
}
