package sn.billetterie.domain.entity;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import jakarta.persistence.CascadeType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.OneToMany;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import sn.billetterie.domain.enums.StatutReservation;

@Entity
@Table(name = "reservation")
public class Reservation {

    @Id
    private UUID id;

    @Column(name = "client_id", nullable = false, length = 64)
    private String clientId;

    @Column(name = "evenement_id", nullable = false)
    private UUID evenementId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private StatutReservation statut;

    @Column(name = "montant_total", nullable = false, precision = 12, scale = 0)
    private BigDecimal montantTotal;

    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    /** Réservation passée sans compte : l'accès se fait par jeton (voir AchatInviteService). */
    @Column(nullable = false)
    private boolean invite;

    @Column(name = "jeton_acces_hash", length = 64)
    private String jetonAccesHash;

    @Column(name = "jeton_retrait_hash", length = 64)
    private String jetonRetraitHash;

    @Version
    private Long version;

    @OneToMany(mappedBy = "reservation", cascade = CascadeType.ALL, orphanRemoval = true)
    private List<LigneReservation> lignes = new ArrayList<>();

    protected Reservation() {
    }

    public Reservation(String clientId, UUID evenementId, Instant maintenant, Instant expiresAt) {
        this.id = UUID.randomUUID();
        this.clientId = clientId;
        this.evenementId = evenementId;
        this.statut = StatutReservation.EN_ATTENTE;
        this.montantTotal = BigDecimal.ZERO;
        this.createdAt = maintenant;
        this.expiresAt = expiresAt;
    }

    /** Marque la réservation comme passée par un invité, accessible avec le jeton dont on garde l'empreinte. */
    public void marquerInvite(String empreinteJetonAcces) {
        this.invite = true;
        this.jetonAccesHash = empreinteJetonAcces;
    }

    public void ajouterLigne(Place place) {
        LigneReservation ligne = new LigneReservation(this, place);
        lignes.add(ligne);
        montantTotal = montantTotal.add(ligne.getPrix());
    }

    /** Statut vu par le client : une réservation en attente échue est déjà considérée expirée. */
    public StatutReservation statutEffectif(Instant maintenant) {
        if (statut == StatutReservation.EN_ATTENTE && !expiresAt.isAfter(maintenant)) {
            return StatutReservation.EXPIREE;
        }
        return statut;
    }

    public UUID getId() { return id; }
    public String getClientId() { return clientId; }
    public UUID getEvenementId() { return evenementId; }
    public StatutReservation getStatut() { return statut; }
    public BigDecimal getMontantTotal() { return montantTotal; }
    public Instant getExpiresAt() { return expiresAt; }
    public Instant getCreatedAt() { return createdAt; }
    public List<LigneReservation> getLignes() { return lignes; }
    public boolean isInvite() { return invite; }
    public String getJetonAccesHash() { return jetonAccesHash; }
    public String getJetonRetraitHash() { return jetonRetraitHash; }
}
