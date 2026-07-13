package com.kostone.marble.controller;

import com.kostone.marble.domain.order.*;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/orders/{orderId}/materials")
@RequiredArgsConstructor
public class MaterialSpecController {

    private final MaterialSpecificationRepository repo;
    private final OrderRepository orderRepo;

    @GetMapping
    @PreAuthorize("hasAnyAuthority('ROLE_SUPER_ADMIN_OWNER','ROLE_FACTORY_MANAGER')")
    public ResponseEntity<List<Map<String, Object>>> list(@PathVariable UUID orderId) {
        return ResponseEntity.ok(
            repo.findByOrderId(orderId).stream().map(m -> {
                var map = new java.util.LinkedHashMap<String, Object>();
                map.put("id", m.getId());
                map.put("marbleType", m.getMarbleType() != null ? m.getMarbleType() : "קוורץ");
                map.put("marbleCompany", m.getMarbleCompany() != null ? m.getMarbleCompany() : "");
                map.put("marbleModelCode", m.getMarbleModelCode());
                map.put("finishType", m.getFinishType());
                map.put("squareMeters", m.getSquareMeters());
                map.put("counterEdgeDetailing", m.getCounterEdgeDetailing() != null ? m.getCounterEdgeDetailing() : "");
                map.put("waterEdgeRequired", m.isWaterEdgeRequired());
                map.put("cooktopBaseFee", m.getCooktopBaseFee());
                map.put("notes", m.getNotes() != null ? m.getNotes() : "");
                return (Map<String, Object>) map;
            }).toList()
        );
    }

    @PostMapping
    @PreAuthorize("hasAuthority('ROLE_SUPER_ADMIN_OWNER')")
    public ResponseEntity<Map<String, Object>> create(@PathVariable UUID orderId,
                                                       @RequestBody Map<String, Object> body) {
        Order order = orderRepo.findByIdAndDeletedAtIsNull(orderId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));

        String marbleModelCode = (String) body.get("marbleModelCode");
        if (marbleModelCode == null || marbleModelCode.isBlank())
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "יש להזין סוג / קוד שיש");

        BigDecimal squareMeters = parseDecimal(body.get("squareMeters"), "שטח (מ\"ר)", true);

        MaterialSpecification spec = new MaterialSpecification();
        spec.setOrder(order);
        String marbleType = (String) body.getOrDefault("marbleType", "קוורץ");
        spec.setMarbleType(marbleType != null && !marbleType.isBlank() ? marbleType : "קוורץ");
        spec.setMarbleCompany((String) body.getOrDefault("marbleCompany", null));
        spec.setMarbleModelCode(marbleModelCode);
        spec.setFinishType((String) body.get("finishType"));
        spec.setSquareMeters(squareMeters);
        spec.setCounterEdgeDetailing((String) body.getOrDefault("counterEdgeDetailing", null));
        spec.setWaterEdgeRequired(Boolean.TRUE.equals(body.get("waterEdgeRequired")));
        if (body.get("cooktopBaseFee") != null)
            spec.setCooktopBaseFee(parseDecimal(body.get("cooktopBaseFee"), "עלות כיריים", false));
        spec.setNotes((String) body.getOrDefault("notes", null));

        repo.save(spec);
        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("id", spec.getId()));
    }

    @PutMapping("/{specId}")
    @PreAuthorize("hasAuthority('ROLE_SUPER_ADMIN_OWNER')")
    public ResponseEntity<Map<String, Object>> update(@PathVariable UUID orderId, @PathVariable UUID specId,
                                                       @RequestBody Map<String, Object> body) {
        MaterialSpecification spec = repo.findById(specId)
                .filter(s -> s.getOrder().getId().equals(orderId))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));

        String marbleModelCode = (String) body.get("marbleModelCode");
        if (marbleModelCode == null || marbleModelCode.isBlank())
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "יש להזין סוג / קוד שיש");

        BigDecimal squareMeters = parseDecimal(body.get("squareMeters"), "שטח (מ\"ר)", true);

        String marbleTypeU = (String) body.getOrDefault("marbleType", "קוורץ");
        spec.setMarbleType(marbleTypeU != null && !marbleTypeU.isBlank() ? marbleTypeU : "קוורץ");
        spec.setMarbleCompany((String) body.getOrDefault("marbleCompany", null));
        spec.setMarbleModelCode(marbleModelCode);
        spec.setFinishType((String) body.get("finishType"));
        spec.setSquareMeters(squareMeters);
        spec.setCounterEdgeDetailing((String) body.getOrDefault("counterEdgeDetailing", null));
        spec.setWaterEdgeRequired(Boolean.TRUE.equals(body.get("waterEdgeRequired")));
        if (body.get("cooktopBaseFee") != null)
            spec.setCooktopBaseFee(parseDecimal(body.get("cooktopBaseFee"), "עלות כיריים", false));
        spec.setNotes((String) body.getOrDefault("notes", null));

        repo.save(spec);
        return ResponseEntity.ok(Map.of("id", spec.getId()));
    }

    @DeleteMapping("/{specId}")
    @PreAuthorize("hasAuthority('ROLE_SUPER_ADMIN_OWNER')")
    public ResponseEntity<Void> delete(@PathVariable UUID orderId, @PathVariable UUID specId) {
        repo.findById(specId).filter(s -> s.getOrder().getId().equals(orderId))
                .ifPresent(repo::delete);
        return ResponseEntity.noContent().build();
    }

    /** @param mustBePositive if true, zero/negative values are rejected; otherwise zero is allowed (e.g. "no cooktop fee"). */
    private BigDecimal parseDecimal(Object value, String fieldLabel, boolean mustBePositive) {
        if (value == null)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "יש להזין " + fieldLabel);
        BigDecimal parsed;
        try {
            parsed = new BigDecimal(value.toString().trim());
        } catch (NumberFormatException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, fieldLabel + " חייב להיות מספר תקין");
        }
        if (mustBePositive ? parsed.signum() <= 0 : parsed.signum() < 0)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    fieldLabel + (mustBePositive ? " חייב להיות גדול מ-0" : " לא יכול להיות שלילי"));
        return parsed;
    }
}
