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
import sn.billetterie.domain.enums.StatutBillet;

@Entity
@Table(name = "billet")
public class Billet {

    @Id
    private UUID id;

    @Column(nullable = false, unique = true)
    private UUID jti;

    @Column(name = "reservation_id", nullable = false)
    private UUID reservationId;

    @Column(name = "evenement_id", nullable = false)
    private UUID evenementId;

    @Column(name = "place_id", nullable = false)
    private UUID placeId;

    @Column(name = "client_id", nullable = false, length = 64)
    private String clientId;

    @Column(name = "categorie_nom", nullable = false, length = 100)
    private String categorieNom;

    @Column(nullable = false, length = 5)
    private String rang;

    @Column(nullable = false)
    private int numero;

    @Column(nullable = false, precision = 12, scale = 0)
    private BigDecimal prix;

    @Column(name = "jwt_token", nullable = false, columnDefinition = "text")
    private String jwtToken;

    @Column(name = "jwt_hash", nullable = false, length = 64)
    private String jwtHash;

    @Column(name = "key_id", nullable = false, length = 40)
    private String keyId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private StatutBillet statut;

    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "date_scan")
    private Instant dateScan;

    @Column(name = "controleur_id", length = 64)
    private String controleurId;

    protected Billet() {
    }

    public Billet(UUID jti, UUID reservationId, UUID evenementId, UUID placeId, String clientId,
                  String categorieNom, String rang, int numero, BigDecimal prix,
                  String jwtToken, String jwtHash, String keyId,
                  StatutBillet statut, Instant expiresAt, Instant createdAt) {
        this.id = UUID.randomUUID();
        this.jti = jti;
        this.reservationId = reservationId;
        this.evenementId = evenementId;
        this.placeId = placeId;
        this.clientId = clientId;
        this.categorieNom = categorieNom;
        this.rang = rang;
        this.numero = numero;
        this.prix = prix;
        this.jwtToken = jwtToken;
        this.jwtHash = jwtHash;
        this.keyId = keyId;
        this.statut = statut;
        this.expiresAt = expiresAt;
        this.createdAt = createdAt;
    }

    public void marquerUtilise(String controleurId, Instant dateScan) {
        this.statut = StatutBillet.UTILISE;
        this.controleurId = controleurId;
        this.dateScan = dateScan;
    }

    public void marquerRembourse() {
        this.statut = StatutBillet.REMBOURSE;
    }

    public void annuler() {
        this.statut = StatutBillet.ANNULE;
    }

    public UUID getId() { return id; }
    public UUID getJti() { return jti; }
    public UUID getReservationId() { return reservationId; }
    public UUID getEvenementId() { return evenementId; }
    public UUID getPlaceId() { return placeId; }
    public String getClientId() { return clientId; }
    public String getCategorieNom() { return categorieNom; }
    public String getRang() { return rang; }
    public int getNumero() { return numero; }
    public BigDecimal getPrix() { return prix; }
    public String getJwtToken() { return jwtToken; }
    public String getJwtHash() { return jwtHash; }
    public String getKeyId() { return keyId; }
    public StatutBillet getStatut() { return statut; }
    public Instant getExpiresAt() { return expiresAt; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getDateScan() { return dateScan; }
    public String getControleurId() { return controleurId; }
}
