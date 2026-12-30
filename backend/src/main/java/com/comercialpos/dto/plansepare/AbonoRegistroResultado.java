package com.comercialpos.dto.plansepare;

public record AbonoRegistroResultado(
        RegistrarAbonoPlanSepareResponse resultado,
        boolean idempotentReplay
) {
}

