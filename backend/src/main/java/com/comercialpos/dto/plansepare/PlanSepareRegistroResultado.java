package com.comercialpos.dto.plansepare;

public record PlanSepareRegistroResultado(
        PlanSepareResponse plan,
        boolean idempotentReplay
) {
}

