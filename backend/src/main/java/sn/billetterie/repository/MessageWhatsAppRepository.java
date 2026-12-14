package sn.billetterie.repository;

import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

import sn.billetterie.domain.entity.MessageWhatsApp;

public interface MessageWhatsAppRepository extends JpaRepository<MessageWhatsApp, UUID> {

    List<MessageWhatsApp> findTop20ByDestinataireOrderByCreatedAtDesc(String destinataire);
}
