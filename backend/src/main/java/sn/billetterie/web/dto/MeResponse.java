package sn.billetterie.web.dto;

import java.util.List;

public record MeResponse(String id, String username, String email, String nomComplet, List<String> roles) {
}
