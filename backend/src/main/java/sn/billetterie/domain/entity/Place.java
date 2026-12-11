package sn.billetterie.domain.entity;

import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import sn.billetterie.domain.enums.StatutPlace;
import sn.billetterie.web.exception.PlaceIndisponibleException;

/**
 * Place numérotée. Toute modification passe par Hibernate, qui génère
 * {@code UPDATE place SET ..., version = v+1 WHERE id = ? AND version = v} :
 * deux transactions concurrentes ne peuvent pas prendre la même place
 * (la seconde obtient 0 ligne modifiée => OptimisticLockException => HTTP 409).
 */
@Entity
@Table(name = "place")
public class Place {

    @Id
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "categorie_id", nullable = false)
    private CategoriePlace categorie;

    @Column(name = "evenement_id", nullable = false)
    private UUID evenementId;

    @Column(nullable = false, length = 5)
    private String rang;

    @Column(nullable = false)
    private int numero;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private StatutPlace statut;

    @Column(name = "reservation_id")
    private UUID reservationId;

    @Version
    private Long version;

    protected Place() {
    }

    public Place(CategoriePlace categorie, String rang, int numero) {
        this.id = UUID.randomUUID();
        this.categorie = categorie;
        this.evenementId = categorie.getEvenement().getId();
        this.rang = rang;
        this.numero = numero;
        this.statut = StatutPlace.LIBRE;
    }

    /** Bloque la place pour une réservation (10 min). Refuse si elle n'est plus libre. */
    public void bloquer(UUID reservationId) {
        if (statut != StatutPlace.LIBRE) {
            throw new PlaceIndisponibleException("La place " + libelle() + " n'est plus disponible");
        }
        this.statut = StatutPlace.BLOQUEE;
        this.reservationId = reservationId;
    }

    public String libelle() {
        return rang + numero;
    }

    /** Rangs A..Z puis AA, AB, ... (identique à la génération SQL de V2). */
    public static String rangPourIndex(int index) {
        if (index < 26) {
            return String.valueOf((char) ('A' + index));
        }
        return "" + (char) ('A' + index / 26 - 1) + (char) ('A' + index % 26);
    }

    public UUID getId() { return id; }
    public CategoriePlace getCategorie() { return categorie; }
    public UUID getEvenementId() { return evenementId; }
    public String getRang() { return rang; }
    public int getNumero() { return numero; }
    public StatutPlace getStatut() { return statut; }
    public UUID getReservationId() { return reservationId; }
}
