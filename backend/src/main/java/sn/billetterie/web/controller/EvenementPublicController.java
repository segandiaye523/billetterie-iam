package sn.billetterie.web.controller;

import java.util.List;
import java.util.UUID;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import sn.billetterie.service.EvenementService;
import sn.billetterie.service.SsePlaceService;
import sn.billetterie.web.dto.EvenementDtos.EvenementDetail;
import sn.billetterie.web.dto.EvenementDtos.EvenementResume;
import sn.billetterie.web.dto.EvenementDtos.PlaceVue;

/** Catalogue public (visiteur non connecté). */
@RestController
@RequestMapping("/api/evenements")
@Tag(name = "Catalogue Public", description = "Consultation libre des événements publiés, plan de salle interactif et flux temps réel SSE")
public class EvenementPublicController {

    private final EvenementService service;
    private final SsePlaceService sse;

    public EvenementPublicController(EvenementService service, SsePlaceService sse) {
        this.service = service;
        this.sse = sse;
    }

    @GetMapping
    @Operation(summary = "Lister les événements publiés à venir avec tarifs et disponibilités")
    public List<EvenementResume> catalogue() {
        return service.catalogue();
    }

    @GetMapping("/{id}")
    @Operation(summary = "Consulter le détail et les catégories de places d'un événement")
    public EvenementDetail detail(@PathVariable UUID id) {
        return service.detail(id);
    }

    @GetMapping("/{id}/places")
    @Operation(summary = "Récupérer le plan complet des places numérotées et leur statut")
    public List<PlaceVue> plan(@PathVariable UUID id) {
        return service.plan(id);
    }

    /** Flux SSE des changements d'état des places (diff, après commit). */
    @GetMapping(path = "/{id}/places/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    @Operation(summary = "S'abonner au flux SSE temps réel des modifications de statut des places")
    public SseEmitter flux(@PathVariable UUID id, HttpServletResponse response) {
        service.visible(id);
        response.setHeader("X-Accel-Buffering", "no"); // désactive le buffering Nginx pour cette réponse
        return sse.abonner(id);
    }
}
