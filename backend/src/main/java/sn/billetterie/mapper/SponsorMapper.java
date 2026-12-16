package sn.billetterie.mapper;

import java.time.LocalDate;

import sn.billetterie.dto.SponsorDtos.SponsorAdminVue;
import sn.billetterie.dto.SponsorDtos.SponsorPublicVue;
import sn.billetterie.entity.Sponsor;

/** Conversion des sponsors vers leurs vues API (vitrine publique et administration). */
public final class SponsorMapper {

    private SponsorMapper() {
    }

    public static SponsorPublicVue versVuePublique(Sponsor s) {
        return new SponsorPublicVue(s.getId(), s.getNom(), s.getDescription(), s.getSiteWeb(),
                s.getNiveau(), s.logoUrl());
    }

    public static SponsorAdminVue versVueAdmin(Sponsor s, LocalDate aujourdhui) {
        return new SponsorAdminVue(s.getId(), s.getNom(), s.getDescription(), s.getSiteWeb(), s.getNiveau(),
                s.getOrdre(), s.isActif(), s.getDateDebut(), s.getDateFin(), s.logoUrl(),
                s.estVisible(aujourdhui), s.getCreatedAt());
    }
}
