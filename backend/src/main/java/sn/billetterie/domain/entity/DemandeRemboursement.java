package sn.billetterie.domain.entity;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import sn.billetterie.domain.enums.StatutDemandeRemboursement;

@Entity
@Table(name = "demande_remboursement")
public class DemandeRemboursement {

    @Id
    private UUID id;

    @Column(name = "reservation_id", nullable = false)
    private UUID reservationId;

    @Column(name = "evenement_id", nullable = false)
    private UUID evenementId;

    @Column(name = "client_id", nullable = false, length = 64)
    private String clientId;

    @Column(nullable = false, precision = 12, scale = 0)
    private BigDecimal montant;

    @Column(nullable = false, length = 500)
    private String motif;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private StatutDemandeRemboursement statut;

    @Column(name = "commentaire_organisateur", length = 500)
    private String commentaireOrganisateur;

    @Column(name = "traite_par", length = 64)
    private String traitePar;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "processed_at")
    private Instant processedAt;

    @Version
    private Long version;

    protected DemandeRemboursement() {
    }

    public DemandeRemboursement(UUID reservationId, UUID evenementId, String clientId,
                                BigDecimal montant, String motif, Instant createdAt) {
        this.id = UUID.randomUUID();
        this.reservationId = reservationId;
        this.evenementId = evenementId;
        this.clientId = clientId;
        this.montant = montant;
        this.motif = motif;
        this.statut = StatutDemandeRemboursement.EN_ATTENTE;
        this.createdAt = createdAt;
    }

    public static DemandeRemboursement approuveeDirectement(UUID reservationId, UUID evenementId, String clientId,
                                                            BigDecimal montant, String motif,
                                                            String traitePar, Instant maintenant) {
        DemandeRemboursement d = new DemandeRemboursement(reservationId, evenementId, clientId, montant, motif, maintenant);
        d.statut = StatutDemandeRemboursement.APPROUVEE;
        d.traitePar = traitePar;
        d.processedAt = maintenant;
        return d;
    }

    public void approuver(String traitePar, String commentaire, Instant processedAt) {
        this.statut = StatutDemandeRemboursement.APPROUVEE;
        this.traitePar = traitePar;
        this.commentaireOrganisateur = normaliserCommentaire(commentaire);
        this.processedAt = processedAt;
    }

    public void refuser(String traitePar, String commentaire, Instant processedAt) {
        this.statut = StatutDemandeRemboursement.REFUSEE;
        this.traitePar = traitePar;
        this.commentaireOrganisateur = normaliserCommentaire(commentaire);
        this.processedAt = processedAt;
    }

    private static String normaliserCommentaire(String commentaire) {
        if (commentaire == null) {
            return null;
        }
        String nettoye = commentaire.trim();
        return nettoye.isEmpty() ? null : nettoye;
    }

    public UUID getId() { return id; }
    public UUID getReservationId() { return reservationId; }
    public UUID getEvenementId() { return evenementId; }
    public String getClientId() { return clientId; }
    public BigDecimal getMontant() { return montant; }
    public String getMotif() { return motif; }
    public StatutDemandeRemboursement getStatut() { return statut; }
    public String getCommentaireOrganisateur() { return commentaireOrganisateur; }
    public String getTraitePar() { return traitePar; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getProcessedAt() { return processedAt; }
    public Long getVersion() { return version; }
}
