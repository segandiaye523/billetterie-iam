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
import sn.billetterie.domain.enums.CanalLivraison;
import sn.billetterie.domain.enums.OperateurPaiement;
import sn.billetterie.domain.enums.StatutPaiement;

@Entity
@Table(name = "paiement")
public class Paiement {

    @Id
    private UUID id;

    @Column(name = "reservation_id", nullable = false)
    private UUID reservationId;

    @Column(name = "client_id", nullable = false, length = 64)
    private String clientId;

    @Column(name = "client_email", length = 254)
    private String clientEmail;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private OperateurPaiement operateur;

    @Column(name = "telephone_masque", nullable = false, length = 30)
    private String telephoneMasque;

    @Column(nullable = false, precision = 12, scale = 0)
    private BigDecimal montant;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private StatutPaiement statut;

    @Column(name = "reference_externe", nullable = false, unique = true, length = 80)
    private String referenceExterne;

    @Enumerated(EnumType.STRING)
    @Column(name = "canal_livraison", nullable = false, length = 10)
    private CanalLivraison canalLivraison = CanalLivraison.EMAIL;

    @Column(name = "whatsapp_destinataire", length = 16)
    private String whatsappDestinataire;

    @Column(name = "nom_acheteur", length = 80)
    private String nomAcheteur;

    @Column(name = "idempotency_key", unique = true, length = 100)
    private String idempotencyKey;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "confirmed_at")
    private Instant confirmedAt;

    @Version
    private Long version;

    protected Paiement() {
    }

    public Paiement(UUID reservationId, String clientId, String clientEmail, OperateurPaiement operateur,
                    String telephoneMasque, BigDecimal montant, String referenceExterne, Instant createdAt) {
        this.id = UUID.randomUUID();
        this.reservationId = reservationId;
        this.clientId = clientId;
        this.clientEmail = clientEmail;
        this.operateur = operateur;
        this.telephoneMasque = telephoneMasque;
        this.montant = montant;
        this.statut = StatutPaiement.INITIE;
        this.referenceExterne = referenceExterne;
        this.createdAt = createdAt;
    }

    public void mettreAJourInitiation(OperateurPaiement operateur, String telephoneMasque, String clientEmail) {
        this.operateur = operateur;
        this.telephoneMasque = telephoneMasque;
        if (clientEmail != null && !clientEmail.isBlank()) {
            this.clientEmail = clientEmail;
        }
    }

    /** Coordonnées de livraison des billets (achat invité : saisies au moment de payer). */
    public void definirLivraison(CanalLivraison canal, String email, String whatsapp, String nom) {
        this.canalLivraison = canal;
        this.whatsappDestinataire = canal == CanalLivraison.WHATSAPP ? whatsapp : null;
        if (canal == CanalLivraison.EMAIL && email != null && !email.isBlank()) {
            this.clientEmail = email;
        }
        this.nomAcheteur = nom;
    }

    public void marquerSucces(Instant confirmedAt, String idempotencyKey) {
        this.statut = StatutPaiement.SUCCES;
        this.confirmedAt = confirmedAt;
        this.idempotencyKey = idempotencyKey;
    }

    public void marquerEchec() {
        this.statut = StatutPaiement.ECHEC;
    }

    public void marquerRembourse() {
        this.statut = StatutPaiement.REMBOURSE;
    }

    public UUID getId() { return id; }
    public UUID getReservationId() { return reservationId; }
    public String getClientId() { return clientId; }
    public String getClientEmail() { return clientEmail; }
    public OperateurPaiement getOperateur() { return operateur; }
    public String getTelephoneMasque() { return telephoneMasque; }
    public BigDecimal getMontant() { return montant; }
    public StatutPaiement getStatut() { return statut; }
    public String getReferenceExterne() { return referenceExterne; }
    public String getIdempotencyKey() { return idempotencyKey; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getConfirmedAt() { return confirmedAt; }
    public Long getVersion() { return version; }
    public CanalLivraison getCanalLivraison() { return canalLivraison; }
    public String getWhatsappDestinataire() { return whatsappDestinataire; }
    public String getNomAcheteur() { return nomAcheteur; }
}
