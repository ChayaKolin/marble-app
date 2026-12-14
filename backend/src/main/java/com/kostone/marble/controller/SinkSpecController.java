package com.kostone.marble.controller;

import com.kostone.marble.domain.order.*;
import lombok.RequiredArgsConstructor;
import org.springframework.http.*;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.*;

@RestController
@RequestMapping("/api/v1/orders/{orderId}/sinks")
@RequiredArgsConstructor
public class SinkSpecController {

    private final SinkSpecificationRepository repo;
    private final OrderRepository orderRepo;

    @GetMapping
    @PreAuthorize("hasAnyAuthority('ROLE_SUPER_ADMIN_OWNER','ROLE_FACTORY_MANAGER')")
    public ResponseEntity<List<Map<String, Object>>> list(@PathVariable UUID orderId) {
        return ResponseEntity.ok(
            repo.findByOrderId(orderId).stream().map(s -> {
                var m = new LinkedHashMap<String, Object>();
                m.put("id", s.getId());
                m.put("brand", s.getBrand());
                m.put("modelName", s.getModelName());
                m.put("widthMm", s.getWidthMm());
                m.put("heightMm", s.getHeightMm());
                m.put("depthMm", s.getDepthMm());
                m.put("color", s.getColor());
                m.put("mountingStyle", s.getMountingStyle());
                m.put("quantity", s.getQuantity());
                m.put("sinkType", s.getSinkType() != null ? s.getSinkType().name() : "SINGLE");
                m.put("cabinetOpeningCm", s.getCabinetOpeningCm() != null ? s.getCabinetOpeningCm() : 0);
                m.put("notes", s.getNotes() != null ? s.getNotes() : "");
                return (Map<String, Object>) m;
            }).toList()
        );
    }

    @PostMapping
    @PreAuthorize("hasAuthority('ROLE_SUPER_ADMIN_OWNER')")
    public ResponseEntity<Map<String, Object>> create(@PathVariable UUID orderId,
                                                       @RequestBody Map<String, Object> body) {
        Order order = orderRepo.findByIdAndDeletedAtIsNull(orderId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));

        SinkSpecification sink = new SinkSpecification();
        sink.setOrder(order);
        sink.setBrand(str(body, "brand", "לא ידוע"));
        sink.setModelName(str(body, "modelName", "לא ידוע"));
        sink.setWidthMm(intVal(body, "widthMm", 0));
        sink.setHeightMm(intVal(body, "heightMm", 0));
        sink.setDepthMm(intVal(body, "depthMm", 0));
        sink.setColor(str(body, "color", ""));
        sink.setMountingStyle(mountingStyle(body));
        sink.setQuantity(quantity(body));
        sink.setSinkType(sinkType(body));
        sink.setCabinetOpeningCm(intValNullable(body, "cabinetOpeningCm"));
        sink.setNotes(str(body, "notes", null));

        repo.save(sink);
        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("id", sink.getId()));
    }

    @PutMapping("/{sinkId}")
    @PreAuthorize("hasAuthority('ROLE_SUPER_ADMIN_OWNER')")
    public ResponseEntity<Map<String, Object>> update(@PathVariable UUID orderId, @PathVariable UUID sinkId,
                                                       @RequestBody Map<String, Object> body) {
        SinkSpecification sink = repo.findById(sinkId)
                .filter(s -> s.getOrder().getId().equals(orderId))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));

        sink.setBrand(str(body, "brand", "לא ידוע"));
        sink.setModelName(str(body, "modelName", "לא ידוע"));
        sink.setWidthMm(intVal(body, "widthMm", 0));
        sink.setHeightMm(intVal(body, "heightMm", 0));
        sink.setDepthMm(intVal(body, "depthMm", 0));
        sink.setColor(str(body, "color", ""));
        sink.setMountingStyle(mountingStyle(body));
        sink.setQuantity(quantity(body));
        sink.setSinkType(sinkType(body));
        sink.setCabinetOpeningCm(intValNullable(body, "cabinetOpeningCm"));
        sink.setNotes(str(body, "notes", null));

        repo.save(sink);
        return ResponseEntity.ok(Map.of("id", sink.getId()));
    }

    @DeleteMapping("/{sinkId}")
    @PreAuthorize("hasAuthority('ROLE_SUPER_ADMIN_OWNER')")
    public ResponseEntity<Void> delete(@PathVariable UUID orderId, @PathVariable UUID sinkId) {
        repo.findById(sinkId).filter(s -> s.getOrder().getId().equals(orderId))
                .ifPresent(repo::delete);
        return ResponseEntity.noContent().build();
    }

    private String str(Map<String, Object> m, String k, String def) {
        Object v = m.get(k); return v != null ? v.toString() : def;
    }
    private int intVal(Map<String, Object> m, String k, int def) {
        Object v = m.get(k); try { return v != null ? Integer.parseInt(v.toString()) : def; } catch (Exception e) { return def; }
    }
    private int quantity(Map<String, Object> body) {
        int value = intVal(body, "quantity", 2);
        if (value < 1 || value > 5) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "כמות הכיורים חייבת להיות בין 1 ל-5");
        }
        return value;
    }
    private Integer intValNullable(Map<String, Object> m, String k) {
        Object v = m.get(k);
        try { int val = v != null ? Integer.parseInt(v.toString()) : 0; return val > 0 ? val : null; }
        catch (Exception e) { return null; }
    }
    private SinkMountStyle mountingStyle(Map<String, Object> m) {
        try { return SinkMountStyle.valueOf(str(m, "mountingStyle", "UNDERMOUNT")); }
        catch (Exception e) { return SinkMountStyle.UNDERMOUNT; }
    }
    private SinkType sinkType(Map<String, Object> m) {
        try { return SinkType.valueOf(str(m, "sinkType", "SINGLE")); }
        catch (Exception e) { return SinkType.SINGLE; }
    }
}
