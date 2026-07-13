package com.kostone.marble.dto.portal;

import com.kostone.marble.domain.order.MaterialSpecification;

import java.math.BigDecimal;

public record PortalMaterialSpec(
        String marbleType,
        String marbleCompany,
        String marbleModelCode,
        String finishType,
        BigDecimal squareMeters,
        String counterEdgeDetailing,
        boolean waterEdgeRequired,
        BigDecimal cooktopBaseFee,
        String notes
) {
    public static PortalMaterialSpec from(MaterialSpecification spec) {
        return new PortalMaterialSpec(
                spec.getMarbleType() != null ? spec.getMarbleType() : "קוורץ",
                spec.getMarbleCompany() != null ? spec.getMarbleCompany() : "",
                spec.getMarbleModelCode(),
                spec.getFinishType(),
                spec.getSquareMeters(),
                spec.getCounterEdgeDetailing(),
                spec.isWaterEdgeRequired(),
                spec.getCooktopBaseFee(),
                spec.getNotes()
        );
    }
}
