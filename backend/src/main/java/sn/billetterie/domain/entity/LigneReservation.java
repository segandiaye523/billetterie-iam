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

/** Ligne figée d'une réservation : conserve place, catégorie et prix au moment de l'achat. */
@Entity
@Table(name = "ligne_reservation")
public class LigneReservation {

    @Id
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "reservation_id", nullable = false)
    private Reservation reservation;

    @Column(name = "place_id", nullable = false)
    private UUID placeId;

    @Column(name = "categorie_nom", nullable = false, length = 100)
    private String categorieNom;

    @Column(nullable = false, length = 5)
    private String rang;

    @Column(nullable = false)
    private int numero;

    @Column(nullable = false, precision = 12, scale = 0)
    private BigDecimal prix;

    protected LigneReservation() {
    }

    LigneReservation(Reservation reservation, Place place) {
        this.id = UUID.randomUUID();
        this.reservation = reservation;
        this.placeId = place.getId();
        this.categorieNom = place.getCategorie().getNom();
        this.rang = place.getRang();
        this.numero = place.getNumero();
        this.prix = place.getCategorie().getPrix();
    }

    public UUID getId() { return id; }
    public UUID getPlaceId() { return placeId; }
    public String getCategorieNom() { return categorieNom; }
    public String getRang() { return rang; }
    public int getNumero() { return numero; }
    public BigDecimal getPrix() { return prix; }
}
