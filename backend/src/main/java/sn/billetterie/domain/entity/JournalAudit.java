package sn.billetterie.domain.entity;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import sn.billetterie.domain.enums.ActionAudit;
import sn.billetterie.domain.enums.ResultatAudit;

/**
 * Trace d'audit immuable des opérations sensibles (F20).
 * La colonne {@code details_chiffres} est protégée au repos par chiffrement authentifié AES-256-GCM.
 */
@Entity
@Table(name = "journal_audit")
public class JournalAudit {

    @Id
    private UUID id;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 40)
    private ActionAudit action;

    @Column(name = "acteur_id", length = 64)
    private String acteurId;

    @Column(name = "acteur_username", length = 120)
    private String acteurUsername;

    @Column(name = "cible_type", nullable = false, length = 40)
    private String cibleType;

    @Column(name = "cible_id", length = 100)
    private String cibleId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private ResultatAudit resultat;

    @Column(nullable = false, length = 300)
    private String resume;

    @Column(name = "details_chiffres", columnDefinition = "text")
    private String detailsChiffres;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    protected JournalAudit() {
    }

    public JournalAudit(ActionAudit action,
                        String acteurId,
                        String acteurUsername,
                        String cibleType,
                        String cibleId,
                        ResultatAudit resultat,
                        String resume,
                        String detailsChiffres,
                        Instant createdAt) {
        this.id = UUID.randomUUID();
        this.action = action;
        this.acteurId = acteurId;
        this.acteurUsername = acteurUsername;
        this.cibleType = cibleType;
        this.cibleId = cibleId;
        this.resultat = resultat;
        this.resume = resume;
        this.detailsChiffres = detailsChiffres;
        this.createdAt = createdAt;
    }

    public UUID getId() { return id; }
    public ActionAudit getAction() { return action; }
    public String getActeurId() { return acteurId; }
    public String getActeurUsername() { return acteurUsername; }
    public String getCibleType() { return cibleType; }
    public String getCibleId() { return cibleId; }
    public ResultatAudit getResultat() { return resultat; }
    public String getResume() { return resume; }
    public String getDetailsChiffres() { return detailsChiffres; }
    public Instant getCreatedAt() { return createdAt; }
}
