package sn.billetterie.service;

import java.time.Clock;
import java.util.List;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import sn.billetterie.entity.MessageWhatsApp;
import sn.billetterie.repository.MessageWhatsAppRepository;
import sn.billetterie.utils.NumeroWhatsApp;

/**
 * Envoi des billets par WhatsApp.
 * <ul>
 *   <li>{@code simulateur} (démo, par défaut) : le message est enregistré et consultable sur
 *       la page « Simulateur WhatsApp », comme Mailpit pour l'e-mail ;</li>
 *   <li>{@code desactive} : rien n'est envoyé, seul un journal est écrit.</li>
 * </ul>
 * Un vrai envoi passe par l'API WhatsApp Business (Meta Cloud API, ou un fournisseur comme
 * Twilio) avec un modèle de message validé : il suffit d'ajouter ce mode ici.
 */
@Service
public class WhatsAppService {

    private static final Logger log = LoggerFactory.getLogger(WhatsAppService.class);

    private final MessageWhatsAppRepository messages;
    private final Clock horloge;
    private final String mode;

    public WhatsAppService(MessageWhatsAppRepository messages, Clock horloge,
                           @Value("${app.whatsapp.mode:simulateur}") String mode) {
        this.messages = messages;
        this.horloge = horloge;
        this.mode = mode;
    }

    public boolean simulateurActif() {
        return "simulateur".equalsIgnoreCase(mode);
    }

    @Transactional
    public void envoyer(String numeroE164, String texte) {
        if (simulateurActif()) {
            messages.save(new MessageWhatsApp(numeroE164, texte, horloge.instant()));
            log.info("WhatsApp (simulateur) : message enregistré pour {}", NumeroWhatsApp.masquer(numeroE164));
        } else {
            log.warn("WhatsApp désactivé : message non envoyé à {}", NumeroWhatsApp.masquer(numeroE164));
        }
    }

    @Transactional(readOnly = true)
    public List<MessageWhatsApp> boiteSimulateur(String numeroE164) {
        return messages.findTop20ByDestinataireOrderByCreatedAtDesc(numeroE164);
    }
}
