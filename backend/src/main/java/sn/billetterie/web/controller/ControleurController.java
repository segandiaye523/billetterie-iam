package sn.billetterie.web.controller;

import java.util.List;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import sn.billetterie.service.ControleBilletService;
import sn.billetterie.web.dto.BilletDtos.HistoriqueScanVue;

@RestController
@RequestMapping("/api/controleur")
@PreAuthorize("hasRole('CONTROLEUR')")
@Tag(name = "Billets QR & Contrôle d'accès")
public class ControleurController {

    private final ControleBilletService controleService;

    public ControleurController(ControleBilletService controleService) {
        this.controleService = controleService;
    }

    @GetMapping("/scans")
    @Operation(summary = "Consulter l'historique des 50 derniers scans effectués par le contrôleur")
    public List<HistoriqueScanVue> derniersScans(@AuthenticationPrincipal Jwt jwt) {
        return controleService.historiqueControleur(jwt.getSubject());
    }
}
