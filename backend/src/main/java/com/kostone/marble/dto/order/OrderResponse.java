package com.kostone.marble.dto.order;

import com.kostone.marble.domain.order.Order;
import com.kostone.marble.domain.order.OrderStatus;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.UUID;

public record OrderResponse(
        UUID id,
        UUID customerId,
        String customerFullName,
        String customerPhone,
        String customerEmail,
        OrderStatus status,
        // Effective address (COALESCE applied)
        String effectiveAddress,
        String effectiveCity,
        Integer effectiveFloor,
        String effectiveApt,
        // Raw override fields (null = inheriting from customer)
        String overrideAddress,
        String overrideCity,
        Integer overrideFloor,
        String overrideApt,
        // Logistics
        BigDecimal elevatorWidthMeters,
        BigDecimal elevatorHeightMeters,
        boolean craneRequired,
        // Financial
        BigDecimal totalGrossAmount,
        BigDecimal agreedDepositAmount,
        OffsetDateTime factorySlaDeadline,
        String notes,
        String workflowDraft,
        // Optional cash breakdown recorded at measurement time
        BigDecimal measurementPaymentTotal,
        BigDecimal measurementPaymentToConsultant,
        BigDecimal measurementPaymentToMeasurer,
        String layoutDocumentUrl,
        String measurementsDocumentUrl,
        OffsetDateTime createdAt,
        OffsetDateTime deletedAt
) {
    public static OrderResponse from(Order o) {
        return new OrderResponse(
                o.getId(),
                o.getCustomer().getId(),
                o.getCustomer().getFullName(),
                o.getCustomer().getPhoneNumber(),
                o.getCustomer().getEmailAddress(),
                o.getStatus(),
                // COALESCE effective address
                o.effectiveAddress(),
                o.effectiveCity(),
                o.effectiveFloor(),
                o.effectiveApt(),
                // Raw overrides
                o.getSiteAddress(),
                o.getSiteCity(),
                o.getSiteFloor(),
                o.getSiteApt(),
                o.getElevatorWidthMeters(),
                o.getElevatorHeightMeters(),
                o.isCraneRequired(),
                o.getTotalGrossAmount(),
                o.getAgreedDepositAmount(),
                o.getFactorySlaDeadline(),
                o.getNotes(),
                o.getWorkflowDraft(),
                o.getMeasurementPaymentTotal(),
                o.getMeasurementPaymentToConsultant(),
                o.getMeasurementPaymentToMeasurer(),
                o.getLayoutDocumentUrl(),
                o.getMeasurementsDocumentUrl(),
                o.getCreatedAt(),
                o.getDeletedAt()
        );
    }
}
