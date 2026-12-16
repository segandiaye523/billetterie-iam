package sn.billetterie.dto;

import java.util.List;

public record MeResponse(String id, String username, String email, String nomComplet, List<String> roles) {
}
