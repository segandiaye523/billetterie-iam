package sn.billetterie.repository;

import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

import sn.billetterie.entity.SponsorLogo;

public interface SponsorLogoRepository extends JpaRepository<SponsorLogo, UUID> {
}
