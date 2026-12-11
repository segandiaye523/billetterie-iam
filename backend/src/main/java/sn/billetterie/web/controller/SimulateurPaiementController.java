package sn.billetterie.web.controller;

import java.util.UUID;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import sn.billetterie.service.PaiementService;
import sn.billetterie.web.dto.PaiementDtos.SimulationRequest;
import sn.billetterie.web.dto.PaiementDtos.WebhookResultatVue;

/**
 * Simulateur Mobile Money (Wave / Orange Money) : déclenche une confirmation signée HMAC-SHA256
 * qui emprunte exactement le même pipeline de vérification et d'idempotence que le webhook externe.
 */
@RestController
@RequestMapping("/api/simulateur/paiements")
@PreAuthorize("hasRole('CLIENT')")
@Tag(name = "Paiements & Webhook HMAC")
public class SimulateurPaiementController {

    private final PaiementService service;

    public SimulateurPaiementController(PaiementService service) {
        this.service = service;
    }

    @PostMapping("/{paiementId}/confirmer")
    @Operation(summary = "Simuler la confirmation ou l'échec d'un paiement Mobile Money via le pipeline HMAC réel")
    public WebhookResultatVue confirmer(@AuthenticationPrincipal Jwt jwt,
                                        @PathVariable UUID paiementId,
                                        @RequestBody(required = false) SimulationRequest demande) {
        return service.simulerConfirmation(jwt.getSubject(), paiementId, demande);
    }
}
