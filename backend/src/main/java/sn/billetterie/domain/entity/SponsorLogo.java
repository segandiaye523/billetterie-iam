package sn.billetterie.domain.entity;

import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** Fichier du logo d'un sponsor (PNG, JPEG ou WebP déjà validé). */
@Entity
@Table(name = "sponsor_logo")
public class SponsorLogo {

    @Id
    @Column(name = "sponsor_id")
    private UUID sponsorId;

    @Column(name = "type_mime", nullable = false, length = 40)
    private String typeMime;

    @Column(nullable = false, columnDefinition = "bytea")
    private byte[] contenu;

    protected SponsorLogo() {
    }

    public SponsorLogo(UUID sponsorId, String typeMime, byte[] contenu) {
        this.sponsorId = sponsorId;
        remplacer(typeMime, contenu);
    }

    public void remplacer(String typeMime, byte[] contenu) {
        this.typeMime = typeMime;
        this.contenu = contenu;
    }

    public UUID getSponsorId() { return sponsorId; }
    public String getTypeMime() { return typeMime; }
    public byte[] getContenu() { return contenu; }
}
