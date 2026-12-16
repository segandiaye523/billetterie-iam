package sn.billetterie.repository;

import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

import sn.billetterie.entity.Sponsor;

public interface SponsorRepository extends JpaRepository<Sponsor, UUID> {

}
