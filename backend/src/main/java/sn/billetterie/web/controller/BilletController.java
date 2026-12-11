package sn.billetterie.web.controller;

import java.util.List;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import sn.billetterie.service.BilletService;
import sn.billetterie.service.ControleBilletService;
import sn.billetterie.web.dto.BilletDtos.BilletVue;
import sn.billetterie.web.dto.BilletDtos.ValidationBilletRequest;
import sn.billetterie.web.dto.BilletDtos.ValidationBilletResponse;

@RestController
@RequestMapping("/api/billets")
@Tag(name = "Billets QR & Contrôle d'accès", description = "Portefeuille de billets QR signés RS256 et contrôle d'entrée anti-rejeu")
public class BilletController {

    private final BilletService billetService;
    private final ControleBilletService controleService;

    public BilletController(BilletService billetService, ControleBilletService controleService) {
        this.billetService = billetService;
        this.controleService = controleService;
    }

    @GetMapping("/mes-billets")
    @PreAuthorize("hasRole('CLIENT')")
    @Operation(summary = "Lister les billets QR signés RS256 du client connecté")
    public List<BilletVue> mesBillets(@AuthenticationPrincipal Jwt jwt) {
        return billetService.mesBillets(jwt.getSubject());
    }

    @PostMapping("/valider")
    @PreAuthorize("hasRole('CONTROLEUR')")
    @Operation(summary = "Valider et consommer atomiquement un billet à l'entrée (QR JWT RS256 ou JTI secours)")
    public ValidationBilletResponse valider(@AuthenticationPrincipal Jwt jwt,
                                            @Valid @RequestBody ValidationBilletRequest demande) {
        return controleService.valider(jwt.getSubject(), demande);
    }
}
