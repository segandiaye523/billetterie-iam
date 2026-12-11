package sn.billetterie.domain.entity;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import sn.billetterie.domain.enums.ModeSaisieScan;
import sn.billetterie.domain.enums.ResultatScan;

@Entity
@Table(name = "historique_scan")
public class HistoriqueScan {

    @Id
    private UUID id;

    @Column(name = "controleur_id", nullable = false, length = 64)
    private String controleurId;

    @Column(name = "billet_id")
    private UUID billetId;

    @Column
    private UUID jti;

    @Column(name = "evenement_id")
    private UUID evenementId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private ResultatScan resultat;

    @Column(nullable = false, length = 250)
    private String message;

    @Enumerated(EnumType.STRING)
    @Column(name = "mode_saisie", nullable = false, length = 20)
    private ModeSaisieScan modeSaisie;

    @Column(name = "scanned_at", nullable = false, updatable = false)
    private Instant scannedAt;

    protected HistoriqueScan() {
    }

    public HistoriqueScan(String controleurId, UUID billetId, UUID jti, UUID evenementId,
                          ResultatScan resultat, String message, ModeSaisieScan modeSaisie, Instant scannedAt) {
        this.id = UUID.randomUUID();
        this.controleurId = controleurId;
        this.billetId = billetId;
        this.jti = jti;
        this.evenementId = evenementId;
        this.resultat = resultat;
        this.message = message;
        this.modeSaisie = modeSaisie;
        this.scannedAt = scannedAt;
    }

    public UUID getId() { return id; }
    public String getControleurId() { return controleurId; }
    public UUID getBilletId() { return billetId; }
    public UUID getJti() { return jti; }
    public UUID getEvenementId() { return evenementId; }
    public ResultatScan getResultat() { return resultat; }
    public String getMessage() { return message; }
    public ModeSaisieScan getModeSaisie() { return modeSaisie; }
    public Instant getScannedAt() { return scannedAt; }
}
