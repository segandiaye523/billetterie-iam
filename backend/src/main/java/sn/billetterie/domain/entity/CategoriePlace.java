package sn.billetterie.domain.entity;

import java.math.BigDecimal;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;

@Entity
@Table(name = "categorie_place")
public class CategoriePlace {

    @Id
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "evenement_id", nullable = false)
    private Evenement evenement;

    @Column(nullable = false, length = 100)
    private String nom;

    @Column(nullable = false, precision = 12, scale = 0)
    private BigDecimal prix;

    @Column(nullable = false)
    private int capacite;

    @Column(name = "places_par_rang", nullable = false)
    private int placesParRang;

    protected CategoriePlace() {
    }

    CategoriePlace(Evenement evenement, String nom, BigDecimal prix, int capacite, int placesParRang) {
        this.id = UUID.randomUUID();
        this.evenement = evenement;
        this.nom = nom;
        this.prix = prix;
        this.capacite = capacite;
        this.placesParRang = placesParRang;
    }

    public UUID getId() { return id; }
    public Evenement getEvenement() { return evenement; }
    public String getNom() { return nom; }
    public BigDecimal getPrix() { return prix; }
    public int getCapacite() { return capacite; }
    public int getPlacesParRang() { return placesParRang; }
}
