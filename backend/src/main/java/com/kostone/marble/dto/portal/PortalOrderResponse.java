package com.kostone.marble.dto.portal;

import com.kostone.marble.domain.order.Order;
import com.kostone.marble.domain.order.OrderStatus;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;

public record PortalOrderResponse(
        UUID id,
        OrderStatus status,
        String statusHe,
        // Customer and project details
        String customerFullName,
        String customerPhone,
        String customerEmail,
        String architectName,
        String architectPhone,
        BigDecimal totalGrossAmount,
        boolean craneRequired,
        BigDecimal elevatorWidthMeters,
        BigDecimal elevatorHeightMeters,
        String notes,
        java.math.BigDecimal craneFee,
        java.math.BigDecimal transportFee,
        // Delivery address
        String effectiveAddress,
        String effectiveCity,
        Integer effectiveFloor,
        String effectiveApt,
        // Documents
        String layoutDocumentUrl,
        String measurementsDocumentUrl,
        // Signature status (for portal actions)
        boolean measurementDisclaimerSigned,
        boolean layoutApprovalSigned,
        boolean finalInstallationSigned,
        // Payment milestones
        List<PaymentMilestoneStatus> paymentMilestones,
        OffsetDateTime createdAt,
        // Order specification (for customer review before signing)
        List<PortalMaterialSpec> materialSpecs,
        List<PortalSinkSpec> sinkSpecs
) {
    private static final Map<OrderStatus, String> STATUS_HE = Map.of(
            OrderStatus.QUOTATION,                   "הצעת מחיר",
            OrderStatus.CLOSED_AWAITING_MEASUREMENT, "סגירה ומחכה למדידה",
            OrderStatus.REVIEWING_LAYOUT,            "לעבור על התוכנית",
            OrderStatus.PRODUCTION,                  "ייצור",
            OrderStatus.AWAITING_INSTALLATION,       "מחכה להתקנה",
            OrderStatus.AWAITING_CUSTOMER_APPROVAL,  "ממתין לאישורך",
            OrderStatus.PENDING_REPAIR,              "מחכה לתיקון",
            OrderStatus.COMPLETED,                   "מושלם",
            OrderStatus.ARCHIVED,                    "ארכיון"
    );

    public static PortalOrderResponse from(
            Order order,
            boolean disclaimerSigned,
            boolean layoutSigned,
            boolean finalInstallationSigned,
            List<PaymentMilestoneStatus> milestones,
            List<PortalMaterialSpec> materialSpecs,
            List<PortalSinkSpec> sinkSpecs) {
        return new PortalOrderResponse(
                order.getId(),
                order.getStatus(),
                STATUS_HE.getOrDefault(order.getStatus(), order.getStatus().name()),
                order.getCustomer().getFullName(),
                order.getCustomer().getPhoneNumber(),
                order.getCustomer().getEmailAddress(),
                order.getCustomer().getArchitectName(),
                order.getCustomer().getArchitectPhone(),
                order.getTotalGrossAmount(),
                order.isCraneRequired(),
                order.getElevatorWidthMeters(),
                order.getElevatorHeightMeters(),
                order.getNotes(),
                java.math.BigDecimal.ZERO,
                java.math.BigDecimal.ZERO,
                order.effectiveAddress(),
                order.effectiveCity(),
                order.effectiveFloor(),
                order.effectiveApt(),
                order.getLayoutDocumentUrl(),
                order.getMeasurementsDocumentUrl(),
                disclaimerSigned,
                layoutSigned,
                finalInstallationSigned,
                milestones,
                order.getCreatedAt(),
                materialSpecs,
                sinkSpecs
        );
    }
}
