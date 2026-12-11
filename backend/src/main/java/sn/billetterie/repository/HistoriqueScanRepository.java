package sn.billetterie.repository;

import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

import sn.billetterie.domain.entity.HistoriqueScan;

public interface HistoriqueScanRepository extends JpaRepository<HistoriqueScan, UUID> {

    List<HistoriqueScan> findTop50ByControleurIdOrderByScannedAtDesc(String controleurId);
}
