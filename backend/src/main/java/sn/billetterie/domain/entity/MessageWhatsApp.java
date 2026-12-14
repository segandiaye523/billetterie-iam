package sn.billetterie.domain.entity;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** Message WhatsApp émis en mode simulateur (démo), consultable comme une boîte Mailpit. */
@Entity
@Table(name = "message_whatsapp")
public class MessageWhatsApp {

    @Id
    private UUID id;

    @Column(nullable = false, length = 16)
    private String destinataire;

    @Column(nullable = false, columnDefinition = "text")
    private String contenu;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    protected MessageWhatsApp() {
    }

    public MessageWhatsApp(String destinataire, String contenu, Instant createdAt) {
        this.id = UUID.randomUUID();
        this.destinataire = destinataire;
        this.contenu = contenu;
        this.createdAt = createdAt;
    }

    public UUID getId() { return id; }
    public String getDestinataire() { return destinataire; }
    public String getContenu() { return contenu; }
    public Instant getCreatedAt() { return createdAt; }
}
