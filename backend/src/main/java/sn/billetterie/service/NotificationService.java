package sn.billetterie.service;

import java.nio.charset.StandardCharsets;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

import jakarta.mail.internet.MimeMessage;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import sn.billetterie.entity.Billet;
import sn.billetterie.enums.CanalLivraison;
import sn.billetterie.event.BilletsEmisEvent;
import sn.billetterie.utils.NumeroWhatsApp;

/**
 * Envoi asynchrone des billets QR par e-mail après validation de la transaction SQL.
 * Une panne SMTP est journalisée mais ne remet jamais en cause le paiement ni les billets émis.
 */
@Service
public class NotificationService {

    private static final Logger log = LoggerFactory.getLogger(NotificationService.class);
    private static final ZoneId ZONE_DAKAR = ZoneId.of("Africa/Dakar");
    private static final DateTimeFormatter FORMAT_DATE = DateTimeFormatter
            .ofPattern("dd/MM/yyyy 'à' HH:mm 'UTC'", Locale.FRENCH)
            .withZone(ZONE_DAKAR);

    private final JavaMailSender mailSender;
    private final QrJwtService qrJwtService;
    private final WhatsAppService whatsApp;
    private final String expediteur;

    public NotificationService(JavaMailSender mailSender,
                               QrJwtService qrJwtService,
                               WhatsAppService whatsApp,
                               @Value("${app.mail.from:no-reply@billetterie.sn}") String expediteur) {
        this.mailSender = mailSender;
        this.qrJwtService = qrJwtService;
        this.whatsApp = whatsApp;
        this.expediteur = expediteur;
    }

    @Async
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void envoyerBillets(BilletsEmisEvent evenement) {
        if (evenement.canal() == CanalLivraison.WHATSAPP) {
            envoyerParWhatsApp(evenement);
        } else {
            envoyerParEmail(evenement);
        }
    }

    private void envoyerParWhatsApp(BilletsEmisEvent evt) {
        String numero = evt.whatsappDestinataire();
        if (numero == null || numero.isBlank()) {
            log.warn("Livraison WhatsApp demandée sans numéro : envoi ignoré ({} billet(s))", evt.billets().size());
            return;
        }
        try {
            whatsApp.envoyer(numero, construireTexteWhatsApp(evt));
        } catch (Exception e) {
            log.warn("Échec d'envoi WhatsApp à {} : {}", NumeroWhatsApp.masquer(numero), e.getMessage());
        }
    }

    /** Texte WhatsApp : pas de pièce jointe, les QR codes s'ouvrent depuis le lien sécurisé. */
    static String construireTexteWhatsApp(BilletsEmisEvent evt) {
        StringBuilder sb = new StringBuilder(512);
        sb.append("🎟️ *Billetterie Sénégal*\n\n");
        sb.append(evt.nomAcheteur() != null && !evt.nomAcheteur().isBlank()
                ? "Bonjour " + evt.nomAcheteur().trim() + ", merci" : "Merci").append(" pour votre achat !\n\n");
        sb.append("*").append(evt.titreEvenement()).append("*\n");
        sb.append("📍 ").append(evt.lieuEvenement()).append("\n");
        if (evt.dateEvenement() != null) {
            sb.append("📅 ").append(FORMAT_DATE.format(evt.dateEvenement())).append("\n");
        }
        sb.append("\n");
        for (Billet b : evt.billets()) {
            sb.append("• ").append(b.getCategorieNom()).append(" — Place ").append(b.getRang()).append(b.getNumero())
              .append("\n");
        }
        sb.append("\nMontant payé : ").append(evt.montantTotal()).append(" FCFA\n\n");
        if (evt.lienBillets() != null) {
            sb.append("👉 Vos billets QR : ").append(evt.lienBillets()).append("\n\n");
        }
        sb.append("Présentez le QR code à l'entrée. Ce lien est personnel : ne le partagez pas.");
        return sb.toString();
    }

    private void envoyerParEmail(BilletsEmisEvent evenement) {
        String destinataire = evenement.emailDestinataire();
        if (destinataire == null || destinataire.isBlank()) {
            log.info("Aucun e-mail destinataire renseigné : envoi SMTP ignoré ({} billet(s))",
                    evenement.billets().size());
            return;
        }

        try {
            MimeMessage message = mailSender.createMimeMessage();
            MimeMessageHelper helper = new MimeMessageHelper(message, true, StandardCharsets.UTF_8.name());
            helper.setFrom(expediteur);
            helper.setTo(destinataire);
            helper.setSubject("Vos billets — " + evenement.titreEvenement());
            helper.setText(construireHtml(evenement), true);

            for (Billet billet : evenement.billets()) {
                byte[] png = qrJwtService.genererQrPng(billet.getJwtToken());
                helper.addInline("qr-" + billet.getJti(), new ByteArrayResource(png), "image/png");
            }

            mailSender.send(message);
            log.info("E-mail de confirmation envoyé à {} ({} billet(s) pour « {} »)",
                    destinataire, evenement.billets().size(), evenement.titreEvenement());
        } catch (Exception e) {
            log.warn("Échec d'envoi de l'e-mail des billets à {} : {}", destinataire, e.getMessage());
        }
    }

    private static String construireHtml(BilletsEmisEvent evt) {
        StringBuilder sb = new StringBuilder(2048);
        sb.append("""
                <!DOCTYPE html>
                <html lang="fr">
                <head><meta charset="UTF-8"></head>
                <body style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1e293b;background:#f8fafc;padding:24px;">
                <div style="max-width:640px;margin:0 auto;background:#ffffff;border-radius:12px;padding:24px;border:1px solid #e2e8f0;">
                  <h1 style="margin:0 0 8px;font-size:20px;color:#0f172a;">Confirmation de vos billets</h1>
                  <p style="margin:0 0 16px;color:#475569;">Présentez chaque QR Code ci-dessous à l'entrée de l'événement.</p>
                  <div style="background:#f1f5f9;border-radius:8px;padding:16px;margin-bottom:20px;">
                """);
        sb.append("    <p style=\"margin:0 0 6px;\"><strong>Événement :</strong> ")
          .append(echapperHtml(evt.titreEvenement())).append("</p>\n");
        sb.append("    <p style=\"margin:0 0 6px;\"><strong>Lieu :</strong> ")
          .append(echapperHtml(evt.lieuEvenement())).append("</p>\n");
        if (evt.dateEvenement() != null) {
            sb.append("    <p style=\"margin:0 0 6px;\"><strong>Date :</strong> ")
              .append(echapperHtml(FORMAT_DATE.format(evt.dateEvenement()))).append("</p>\n");
        }
        sb.append("    <p style=\"margin:0;\"><strong>Montant payé :</strong> ")
          .append(evt.montantTotal()).append(" FCFA</p>\n");
        sb.append("  </div>\n");

        if (evt.lienBillets() != null) {
            sb.append("  <p style=\"margin:0 0 20px;text-align:center;\"><a href=\"")
              .append(echapperHtml(evt.lienBillets()))
              .append("\" style=\"display:inline-block;background:#059669;color:#ffffff;text-decoration:none;"
                      + "font-weight:700;padding:12px 22px;border-radius:10px;\">Retrouver mes billets en ligne</a></p>\n");
        }

        for (Billet b : evt.billets()) {
            String cid = "qr-" + b.getJti();
            sb.append("  <div style=\"border:1px solid #cbd5e1;border-radius:10px;padding:16px;margin-bottom:16px;text-align:center;\">\n");
            sb.append("    <div style=\"font-weight:700;font-size:16px;margin-bottom:4px;\">")
              .append(echapperHtml(b.getCategorieNom()))
              .append(" — Rang ").append(echapperHtml(b.getRang()))
              .append(", Place ").append(b.getNumero())
              .append(" (").append(b.getPrix()).append(" FCFA)</div>\n");
            sb.append("    <div style=\"font-size:12px;color:#64748b;margin-bottom:12px;\">Réf. billet (jti) : <code>")
              .append(b.getJti()).append("</code></div>\n");
            sb.append("    <img src=\"cid:").append(cid)
              .append("\" alt=\"QR Code Billet\" width=\"220\" height=\"220\" style=\"display:inline-block;border:1px solid #e2e8f0;border-radius:8px;\" />\n");
            sb.append("  </div>\n");
        }

        sb.append("""
                  <p style="margin:16px 0 0;font-size:12px;color:#94a3b8;text-align:center;">
                    Billetterie sécurisée — Chaque billet est signé cryptographiquement (RS256) et à usage unique.
                  </p>
                </div>
                </body>
                </html>
                """);
        return sb.toString();
    }

    private static String echapperHtml(String valeur) {
        if (valeur == null) {
            return "";
        }
        return valeur
                .replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace("\"", "&quot;")
                .replace("'", "&#39;");
    }
}
