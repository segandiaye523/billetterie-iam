package sn.billetterie.web.controller;

import java.util.List;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import sn.billetterie.service.NumeroWhatsApp;
import sn.billetterie.service.WhatsAppService;
import sn.billetterie.web.dto.InviteDtos.MessageWhatsAppVue;
import sn.billetterie.web.exception.RessourceIntrouvableException;

/**
 * Boîte de réception du simulateur WhatsApp (démo uniquement, comme Mailpit).
 * Répond 404 dès que {@code app.whatsapp.mode} n'est pas {@code simulateur}.
 */
@RestController
@RequestMapping("/api/demo/whatsapp")
@Tag(name = "Achat sans compte")
public class SimulateurWhatsAppController {

    private final WhatsAppService whatsApp;

    public SimulateurWhatsAppController(WhatsAppService whatsApp) {
        this.whatsApp = whatsApp;
    }

    @GetMapping("/{numero}")
    @Operation(summary = "Démo : messages WhatsApp reçus par un numéro (mode simulateur uniquement)")
    public List<MessageWhatsAppVue> boite(@PathVariable String numero) {
        if (!whatsApp.simulateurActif()) {
            throw new RessourceIntrouvableException("Simulateur WhatsApp désactivé");
        }
        return whatsApp.boiteSimulateur(NumeroWhatsApp.normaliser(numero)).stream()
                .map(m -> new MessageWhatsAppVue(m.getId(), m.getContenu(), m.getCreatedAt()))
                .toList();
    }
}
