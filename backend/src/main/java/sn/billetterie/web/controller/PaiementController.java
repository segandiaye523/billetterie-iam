package sn.billetterie.web.controller;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import sn.billetterie.service.PaiementService;
import sn.billetterie.web.dto.PaiementDtos.InitiationPaiementRequest;
import sn.billetterie.web.dto.PaiementDtos.PaiementInitieVue;
import sn.billetterie.web.dto.PaiementDtos.WebhookResultatVue;

@RestController
@RequestMapping("/api/paiements")
@Tag(name = "Paiements & Webhook HMAC", description = "Paiement Mobile Money (Wave / Orange Money), webhook signé HMAC-SHA256 et double idempotence")
public class PaiementController {

    private final PaiementService service;

    public PaiementController(PaiementService service) {
        this.service = service;
    }

    @PostMapping("/initier")
    @PreAuthorize("hasRole('CLIENT')")
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Initier un paiement Mobile Money pour une réservation en attente")
    public PaiementInitieVue initier(@AuthenticationPrincipal Jwt jwt,
                                     @Valid @RequestBody InitiationPaiementRequest demande) {
        return service.initier(jwt.getSubject(), jwt.getClaimAsString("email"), demande);
    }

    /**
     * Endpoint public appelé par l'opérateur de paiement : authentifié par signature HMAC-SHA256
     * sur les octets bruts du corps HTTP et protégé contre le rejeu par {@code X-Idempotency-Key}.
     */
    @PostMapping("/webhook")
    @Operation(summary = "Recevoir une notification opérateur signée HMAC-SHA256 et idempotente")
    public WebhookResultatVue webhook(
            @RequestBody(required = false) byte[] rawBody,
            @RequestHeader(value = "X-Webhook-Signature", required = false) String signature,
            @RequestHeader(value = "X-Idempotency-Key", required = false) String idempotencyKey) {
        return service.traiterWebhook(rawBody, signature, idempotencyKey);
    }
}
