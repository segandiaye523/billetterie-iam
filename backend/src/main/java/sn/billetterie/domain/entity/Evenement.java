package sn.billetterie.domain.entity;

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
import jakarta.persistence.OrderBy;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import sn.billetterie.domain.enums.StatutEvenement;
import sn.billetterie.domain.enums.TypeEvenement;
import sn.billetterie.web.exception.RegleMetierException;

@Entity
@Table(name = "evenement")
public class Evenement {

    @Id
    private UUID id;

    /** "sub" Keycloak de l'organisateur propriétaire. */
    @Column(name = "organisateur_id", nullable = false, length = 64)
    private String organisateurId;

    @Column(nullable = false, length = 200)
    private String titre;

    @Column(length = 2000)
    private String description;

    @Column(nullable = false, length = 200)
    private String lieu;

    @Column(name = "date_debut", nullable = false)
    private Instant dateDebut;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private StatutEvenement statut;

    @Enumerated(EnumType.STRING)
    @Column(name = "type_evenement", nullable = false, length = 30)
    private TypeEvenement typeEvenement;

    /** Chemin local (/images/evenements/...) ou data:image/...;base64,... conforme CSP. */
    @Column(name = "image_url", columnDefinition = "TEXT")
    private String imageUrl;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Version
    private Long version;

    @OneToMany(mappedBy = "evenement", cascade = CascadeType.ALL, orphanRemoval = true)
    @OrderBy("prix DESC")
    private List<CategoriePlace> categories = new ArrayList<>();

    protected Evenement() {
    }

    public Evenement(String organisateurId, String titre, String description, String lieu, Instant dateDebut) {
        this(organisateurId, titre, description, lieu, dateDebut, TypeEvenement.AUTRE, null);
    }

    public Evenement(String organisateurId, String titre, String description, String lieu, Instant dateDebut,
                     TypeEvenement typeEvenement, String imageUrl) {
        this.id = UUID.randomUUID();
        this.organisateurId = organisateurId;
        this.titre = titre;
        this.description = description;
        this.lieu = lieu;
        this.dateDebut = dateDebut;
        this.statut = StatutEvenement.BROUILLON;
        this.typeEvenement = typeEvenement != null ? typeEvenement : TypeEvenement.AUTRE;
        this.imageUrl = normaliserImageUrl(imageUrl);
        this.createdAt = Instant.now();
    }

    public CategoriePlace ajouterCategorie(String nom, java.math.BigDecimal prix, int capacite, int placesParRang) {
        CategoriePlace c = new CategoriePlace(this, nom, prix, capacite, placesParRang);
        categories.add(c);
        return c;
    }

    public void modifier(String titre, String description, String lieu, Instant dateDebut,
                         TypeEvenement typeEvenement, String imageUrl) {
        if (statut == StatutEvenement.ANNULE) {
            throw new RegleMetierException("Un événement annulé ne peut plus être modifié");
        }
        this.titre = titre;
        this.description = description;
        this.lieu = lieu;
        this.dateDebut = dateDebut;
        if (typeEvenement != null) {
            this.typeEvenement = typeEvenement;
        }
        this.imageUrl = normaliserImageUrl(imageUrl);
    }

    private static String normaliserImageUrl(String brute) {
        if (brute == null) {
            return null;
        }
        String val = brute.trim();
        if (val.isEmpty()) {
            return null;
        }
        if (val.startsWith("/images/") || val.startsWith("data:image/")) {
            return val;
        }
        throw new RegleMetierException("Format de visuel non autorisé par la politique CSP (utilisez la galerie ou l'import local)");
    }

    public void publier() {
        if (statut != StatutEvenement.BROUILLON) {
            throw new RegleMetierException("Seul un brouillon peut être publié");
        }
        statut = StatutEvenement.PUBLIE;
    }

    public void annuler() {
        if (statut == StatutEvenement.ANNULE) {
            throw new RegleMetierException("L'événement est déjà annulé");
        }
        statut = StatutEvenement.ANNULE;
    }

    public boolean estOuvertALaReservation(Instant maintenant) {
        return statut == StatutEvenement.PUBLIE && dateDebut.isAfter(maintenant);
    }

    public UUID getId() { return id; }
    public String getOrganisateurId() { return organisateurId; }
    public String getTitre() { return titre; }
    public String getDescription() { return description; }
    public String getLieu() { return lieu; }
    public Instant getDateDebut() { return dateDebut; }
    public StatutEvenement getStatut() { return statut; }
    public TypeEvenement getTypeEvenement() { return typeEvenement; }
    public String getImageUrl() { return imageUrl; }
    public Instant getCreatedAt() { return createdAt; }
    public List<CategoriePlace> getCategories() { return categories; }
}
