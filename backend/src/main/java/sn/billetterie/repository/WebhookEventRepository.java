package sn.billetterie.repository;

import org.springframework.data.jpa.repository.JpaRepository;

import sn.billetterie.domain.entity.WebhookEvent;

public interface WebhookEventRepository extends JpaRepository<WebhookEvent, String> {
}
