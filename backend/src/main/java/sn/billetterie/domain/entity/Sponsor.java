package sn.billetterie.domain.entity;

import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import sn.billetterie.domain.enums.NiveauSponsor;
import sn.billetterie.web.exception.RegleMetierException;

/**
 * Sponsor / partenaire affiché sur la vitrine publique.
 * Le fichier du logo est stocké à part ({@link SponsorLogo}) pour ne jamais charger de binaire dans les listes.
 */
@Entity
@Table(name = "sponsor")
public class Sponsor {

    @Id
    private UUID id;

    @Column(nullable = false, length = 120)
    private String nom;

    @Column(length = 300)
    private String description;

    @Column(name = "site_web", length = 300)
    private String siteWeb;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private NiveauSponsor niveau;

    @Column(nullable = false)
    private int ordre;

    @Column(nullable = false)
    private boolean actif;

    @Column(name = "date_debut")
    private LocalDate dateDebut;

    @Column(name = "date_fin")
    private LocalDate dateFin;

    /** Logo fourni avec l'application (/images/sponsors/...), utilisé tant qu'aucun fichier n'est importé. */
    @Column(name = "logo_chemin", length = 300)
    private String logoChemin;

    /** Date du dernier import de logo : sert aussi de clé de cache côté navigateur. */
    @Column(name = "logo_maj")
    private Instant logoMaj;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Version
    private Long version;

    protected Sponsor() {
    }

    public Sponsor(String nom, String description, String siteWeb, NiveauSponsor niveau, int ordre,
                   boolean actif, LocalDate dateDebut, LocalDate dateFin, Instant maintenant) {
        this.id = UUID.randomUUID();
        this.createdAt = maintenant;
        modifier(nom, description, siteWeb, niveau, ordre, actif, dateDebut, dateFin);
    }

    public void modifier(String nom, String description, String siteWeb, NiveauSponsor niveau, int ordre,
                         boolean actif, LocalDate dateDebut, LocalDate dateFin) {
        if (dateDebut != null && dateFin != null && dateFin.isBefore(dateDebut)) {
            throw new RegleMetierException("La date de fin du partenariat doit être postérieure à la date de début");
        }
        this.nom = nom.trim();
        this.description = vide(description);
        this.siteWeb = vide(siteWeb);
        this.niveau = niveau;
        this.ordre = ordre;
        this.actif = actif;
        this.dateDebut = dateDebut;
        this.dateFin = dateFin;
    }

    /** Visible sur le site : actif et dans sa période de partenariat (bornes incluses). */
    public boolean estVisible(LocalDate aujourdhui) {
        return actif
                && (dateDebut == null || !aujourdhui.isBefore(dateDebut))
                && (dateFin == null || !aujourdhui.isAfter(dateFin));
    }

    public void logoImporte(Instant quand) { this.logoMaj = quand; }
    public void logoRetire() { this.logoMaj = null; this.logoChemin = null; }
    public void deplacer(int nouvelOrdre) { this.ordre = nouvelOrdre; }

    /** URL du logo servie par la même origine (compatible CSP img-src 'self'), ou null. */
    public String logoUrl() {
        if (logoMaj != null) {
            return "/api/sponsors/" + id + "/logo?v=" + logoMaj.toEpochMilli();
        }
        return logoChemin;
    }

    private static String vide(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    public UUID getId() { return id; }
    public String getNom() { return nom; }
    public String getDescription() { return description; }
    public String getSiteWeb() { return siteWeb; }
    public NiveauSponsor getNiveau() { return niveau; }
    public int getOrdre() { return ordre; }
    public boolean isActif() { return actif; }
    public LocalDate getDateDebut() { return dateDebut; }
    public LocalDate getDateFin() { return dateFin; }
    public Instant getCreatedAt() { return createdAt; }
}
