package sn.billetterie.domain.entity;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.PostLoad;
import jakarta.persistence.PostPersist;
import jakarta.persistence.Table;
import jakarta.persistence.Transient;
import org.springframework.data.domain.Persistable;

@Entity
@Table(name = "webhook_event")
public class WebhookEvent implements Persistable<String> {

    @Id
    @Column(name = "idempotency_key", nullable = false, length = 100)
    private String idempotencyKey;

    @Column(name = "paiement_id")
    private UUID paiementId;

    @Column(name = "statut_resultat", nullable = false, length = 30)
    private String statutResultat;

    @Column(name = "processed_at", nullable = false, updatable = false)
    private Instant processedAt;

    @Transient
    private boolean nouveau = true;

    protected WebhookEvent() {
    }

    public WebhookEvent(String idempotencyKey, UUID paiementId, String statutResultat, Instant processedAt) {
        this.idempotencyKey = idempotencyKey;
        this.paiementId = paiementId;
        this.statutResultat = statutResultat;
        this.processedAt = processedAt;
    }

    @Override
    public String getId() {
        return idempotencyKey;
    }

    @Override
    public boolean isNew() {
        return nouveau;
    }

    @PostPersist
    @PostLoad
    void marquerExistant() {
        this.nouveau = false;
    }

    public String getIdempotencyKey() { return idempotencyKey; }
    public UUID getPaiementId() { return paiementId; }
    public String getStatutResultat() { return statutResultat; }
    public Instant getProcessedAt() { return processedAt; }
}
