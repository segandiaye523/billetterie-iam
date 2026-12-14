package sn.billetterie.web.controller;

import java.time.Duration;
import java.util.List;
import java.util.UUID;

import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import sn.billetterie.domain.entity.SponsorLogo;
import sn.billetterie.service.SponsorService;
import sn.billetterie.web.dto.SponsorDtos.SponsorPublicVue;

/** Vitrine publique des partenaires (visiteur non connecté). */
@RestController
@RequestMapping("/api/sponsors")
@Tag(name = "Partenaires", description = "Sponsors visibles sur le site et leurs logos")
public class SponsorPublicController {

    private final SponsorService service;

    public SponsorPublicController(SponsorService service) {
        this.service = service;
    }

    @GetMapping
    @Operation(summary = "Lister les sponsors actifs dans leur période de partenariat")
    public List<SponsorPublicVue> vitrine() {
        return service.vitrine();
    }

    @GetMapping("/{id}/logo")
    @Operation(summary = "Télécharger le logo importé d'un sponsor")
    public ResponseEntity<byte[]> logo(@PathVariable UUID id) {
        SponsorLogo logo = service.logo(id);
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(logo.getTypeMime()))
                // l'URL change à chaque import (?v=...) : le cache peut être long
                .cacheControl(CacheControl.maxAge(Duration.ofDays(30)).cachePublic())
                .header("Content-Disposition", "inline")
                .body(logo.getContenu());
    }
}
