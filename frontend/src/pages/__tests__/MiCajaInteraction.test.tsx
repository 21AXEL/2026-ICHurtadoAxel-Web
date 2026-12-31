import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MiCajaPage } from '../MiCajaPage';
import { ApiError } from '../../services/apiClient';
import * as cajaService from '../../services/cajaService';
import type { DetalleSesionCaja, EstadoCajaActual, SesionCajaItem } from '../../types/caja';
import { formatUsd } from '../../utils/productPresentation';
import { formatSignedUsd } from '../../utils/usdDenominations';

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 2,
      username: 'esme',
      nombreCompleto: 'Esmeralda Cajera',
      rol: 'CAJERO',
      activo: true,
    },
    isAuthenticated: true,
    isLoading: false,
    login: vi.fn(),
    logout: vi.fn(),
    refreshSession: vi.fn(),
  }),
}));

vi.mock('../../services/cajaService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/cajaService')>();
  return {
    ...actual,
    abrirCaja: vi.fn(),
    obtenerCajaActual: vi.fn(),
    obtenerResumenCajaActual: vi.fn(),
    cerrarCaja: vi.fn(),
    listarMisSesionesCaja: vi.fn(),
    obtenerDetalleMiSesionCaja: vi.fn(),
  };
});

function buildOpenSession(): {
  estado: EstadoCajaActual;
  resumen: DetalleSesionCaja;
  sesiones: SesionCajaItem[];
  detalleCerrada: DetalleSesionCaja;
} {
  const sesionAbierta: SesionCajaItem = {
    id: 2,
    usuarioId: 2,
    usuarioUsername: 'esme',
    usuarioNombre: 'Esmeralda Cajera',
    fechaApertura: '2026-12-31T08:00:00-05:00',
    fechaCierre: null,
    montoInicial: 50,
    estado: 'ABIERTA',
    totalEfectivoEsperado: null,
    totalContadoEfectivo: null,
    diferenciaEfectivo: null,
    resultadoCuadre: null,
    totalTransferencias: null,
    totalTarjetas: null,
    observacionCierre: null,
  };

  const sesionCerrada: SesionCajaItem = {
    id: 1,
    usuarioId: 2,
    usuarioUsername: 'esme',
    usuarioNombre: 'Esmeralda Cajera',
    fechaApertura: '2026-12-30T08:00:00-05:00',
    fechaCierre: '2026-12-30T18:00:00-05:00',
    montoInicial: 50,
    estado: 'CERRADA',
    totalEfectivoEsperado: 125,
    totalContadoEfectivo: 125,
    diferenciaEfectivo: 0,
    resultadoCuadre: 'CUADRADA',
    totalTransferencias: 30,
    totalTarjetas: 20,
    observacionCierre: 'Turno cuadrado sin novedad',
  };

  const resumen: DetalleSesionCaja = {
    sesion: sesionAbierta,
    resumenFinanciero: {
      montoInicial: 50,
      totalVentasEfectivo: 50,
      cantidadVentasEfectivo: 2,
      totalVentasTransferencia: 40,
      cantidadVentasTransferencia: 1,
      totalVentasTarjeta: 30,
      cantidadVentasTarjeta: 1,
      totalAbonosEfectivo: 25,
      cantidadAbonosEfectivo: 1,
      totalAbonosTransferencia: 0,
      cantidadAbonosTransferencia: 0,
      totalAbonosTarjeta: 0,
      cantidadAbonosTarjeta: 0,
      totalEgresosEfectivo: 0,
      cantidadEgresosEfectivo: 0,
      totalIngresosEfectivo: 75,
      totalEfectivoEsperado: 125,
      totalTransferencias: 40,
      totalTarjetas: 30,
      cantidadMovimientos: 5,
    },
    resultadoCuadre: null,
    arqueoDenominaciones: [],
  };

  const detalleCerrada: DetalleSesionCaja = {
    sesion: sesionCerrada,
    resumenFinanciero: {
      montoInicial: 50,
      totalVentasEfectivo: 75,
      cantidadVentasEfectivo: 2,
      totalVentasTransferencia: 30,
      cantidadVentasTransferencia: 1,
      totalVentasTarjeta: 20,
      cantidadVentasTarjeta: 1,
      totalAbonosEfectivo: 0,
      cantidadAbonosEfectivo: 0,
      totalAbonosTransferencia: 0,
      cantidadAbonosTransferencia: 0,
      totalAbonosTarjeta: 0,
      cantidadAbonosTarjeta: 0,
      totalEgresosEfectivo: 0,
      cantidadEgresosEfectivo: 0,
      totalIngresosEfectivo: 75,
      totalEfectivoEsperado: 125,
      totalTransferencias: 30,
      totalTarjetas: 20,
      cantidadMovimientos: 4,
    },
    resultadoCuadre: 'CUADRADA',
    arqueoDenominaciones: [
      { id: 1, tipoMoneda: 'BILLETE', valorDenominacion: 100, cantidad: 1, subtotal: 100 },
      { id: 2, tipoMoneda: 'BILLETE', valorDenominacion: 20, cantidad: 1, subtotal: 20 },
      { id: 3, tipoMoneda: 'BILLETE', valorDenominacion: 5, cantidad: 1, subtotal: 5 },
    ],
  };

  return {
    estado: { tieneCajaAbierta: true, sesion: sesionAbierta },
    resumen,
    sesiones: [sesionAbierta, sesionCerrada],
    detalleCerrada,
  };
}

describe('MiCajaPage — Rediseño compacto y estados del arqueo (Fases 9D.3B y 9D.3B.1)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('distingue Pendiente, En proceso y Revisado (FALTANTE/CUADRADA/SOBRANTE), Limpiar, Ocultar, cancelación y doble cierre', async () => {
    const user = userEvent.setup();
    const data = buildOpenSession();

    let isClosedNow = false;
    vi.mocked(cajaService.obtenerCajaActual).mockImplementation(async () =>
      isClosedNow ? { tieneCajaAbierta: false, sesion: null } : data.estado
    );
    vi.mocked(cajaService.obtenerResumenCajaActual).mockImplementation(async () => data.resumen);
    vi.mocked(cajaService.listarMisSesionesCaja).mockImplementation(async () =>
      isClosedNow ? [data.sesiones[1]] : data.sesiones
    );

    render(
      <MemoryRouter initialEntries={['/cajero/mi-caja']}>
        <MiCajaPage />
      </MemoryRouter>
    );

    // 1. Inicio sin conteo: PENDIENTE DE CONTEO, sin FALTANTE ni diferencia negativa falsa
    expect(await screen.findByText('Sesión #2')).toBeTruthy();
    expect(screen.getByText('Efectivo en gaveta')).toBeTruthy();
    expect(screen.getByText('Pagos electrónicos')).toBeTruthy();
    expect(screen.getByText('Fuera de gaveta')).toBeTruthy();
    expect(screen.getByText(formatUsd(40))).toBeTruthy();
    expect(screen.getByText(formatUsd(30))).toBeTruthy();

    expect(screen.getByText('Pendiente de conteo')).toBeTruthy();
    expect(screen.queryByText('FALTANTE')).toBeNull();
    expect(screen.queryByText(formatSignedUsd(-125))).toBeNull();

    // 2. Abrir arqueo sin tocar denominaciones -> sigue PENDIENTE y bloquea «Revisar cierre»
    await user.click(screen.getByRole('button', { name: 'Realizar arqueo' }));
    const billete100 = await screen.findByLabelText('Cantidad de Billete $100.00');
    const revisarBtn = screen.getByRole('button', { name: 'Revisar cierre' }) as HTMLButtonElement;
    const confirmarCheck = screen.getByLabelText(
      /Confirmo que terminé de contar físicamente todas las denominaciones/i
    ) as HTMLInputElement;

    expect(screen.getByText('Pendiente de conteo')).toBeTruthy();
    expect(screen.queryByText('FALTANTE')).toBeNull();
    expect(revisarBtn.disabled).toBe(true);
    expect(confirmarCheck.checked).toBe(false);

    // 3. Conteo provisional: escribir 1x$100 -> EN PROCESO (sin FALTANTE confirmado aún, cierre bloqueado)
    await user.clear(billete100);
    await user.type(billete100, '1');
    expect(screen.getByText('En proceso')).toBeTruthy();
    expect(screen.getByText(/Contado provisional:/i)).toBeTruthy();
    expect(screen.getByText(/Dif\. provisional:/i)).toBeTruthy();
    expect(screen.queryByText('FALTANTE')).toBeNull();
    expect(revisarBtn.disabled).toBe(true);

    // 4. Ocultar y volver a abrir conserva las cantidades introducidas y el estado
    await user.click(screen.getAllByRole('button', { name: 'Ocultar arqueo' })[0]);
    expect(screen.queryByLabelText('Cantidad de Billete $100.00')).toBeNull();
    expect(screen.getByText('En proceso')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Realizar arqueo' }));
    expect(
      (screen.getByLabelText('Cantidad de Billete $100.00') as HTMLInputElement).value
    ).toBe('1');

    // 5. Confirmar conteo inferior ($100 vs $125) -> FALTANTE real y habilita Revisar cierre
    await user.click(
      screen.getByLabelText(/Confirmo que terminé de contar físicamente todas las denominaciones/i)
    );
    expect(screen.getByText('FALTANTE')).toBeTruthy();
    expect(screen.getByText(formatSignedUsd(-25))).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Revisar cierre' }) as HTMLButtonElement).disabled).toBe(
      false
    );

    // 6. Modificar a conteo exacto ($125 = 1x$100 + 1x$20 + 1x$5) -> vuelve a En proceso; al confirmar -> CUADRADA
    await user.clear(screen.getByLabelText('Cantidad de Billete $20.00'));
    await user.type(screen.getByLabelText('Cantidad de Billete $20.00'), '1');
    await user.clear(screen.getByLabelText('Cantidad de Billete $5.00'));
    await user.type(screen.getByLabelText('Cantidad de Billete $5.00'), '1');
    expect(screen.getByText('En proceso')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Revisar cierre' }) as HTMLButtonElement).disabled).toBe(
      true
    );

    await user.click(
      screen.getByLabelText(/Confirmo que terminé de contar físicamente todas las denominaciones/i)
    );
    expect(screen.getByText('CUADRADA')).toBeTruthy();

    // 7. Modificar a conteo superior ($135 = +1x$10) -> En proceso; al confirmar -> SOBRANTE
    await user.clear(screen.getByLabelText('Cantidad de Billete $10.00'));
    await user.type(screen.getByLabelText('Cantidad de Billete $10.00'), '1');
    expect(screen.getByText('En proceso')).toBeTruthy();
    await user.click(
      screen.getByLabelText(/Confirmo que terminé de contar físicamente todas las denominaciones/i)
    );
    expect(screen.getByText('SOBRANTE')).toBeTruthy();
    expect(screen.getByText(formatSignedUsd(10))).toBeTruthy();

    // 8. Botón Limpiar restablece todo y devuelve a Pendiente de conteo
    await user.click(screen.getByRole('button', { name: 'Limpiar' }));
    expect(screen.getByText('Pendiente de conteo')).toBeTruthy();
    expect(screen.queryByText('FALTANTE')).toBeNull();
    expect(screen.queryByText('SOBRANTE')).toBeNull();
    expect((screen.getByLabelText('Cantidad de Billete $100.00') as HTMLInputElement).value).toBe('0');
    expect((screen.getByRole('button', { name: 'Revisar cierre' }) as HTMLButtonElement).disabled).toBe(
      true
    );

    // 9. Conteo legítimo e intencional de $0,00: exigir confirmación explícita y mostrar FALTANTE real
    await user.click(
      screen.getByLabelText(/Confirmo que terminé de contar físicamente todas las denominaciones/i)
    );
    expect(screen.getByText('FALTANTE')).toBeTruthy();
    expect(screen.getByText(formatSignedUsd(-125))).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Revisar cierre' }) as HTMLButtonElement).disabled).toBe(
      false
    );

    // 10. Abrir modal de confirmación de cierre y cancelar -> no cierra la caja
    await user.click(screen.getByRole('button', { name: 'Revisar cierre' }));
    const closeModal = await screen.findByRole('dialog', { name: 'Confirmar cierre de caja' });
    expect(within(closeModal).getByText('#2')).toBeTruthy();
    expect(within(closeModal).getByText('Esmeralda Cajera')).toBeTruthy();
    expect(within(closeModal).getByText(formatUsd(125))).toBeTruthy();
    expect(within(closeModal).getByText(formatSignedUsd(-125))).toBeTruthy();

    await user.click(within(closeModal).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog', { name: 'Confirmar cierre de caja' })).toBeNull();
    expect(cajaService.cerrarCaja).not.toHaveBeenCalled();

    // 11. Protección contra doble confirmación de cierre
    let resolveClose!: (detail: DetalleSesionCaja) => void;
    vi.mocked(cajaService.cerrarCaja).mockImplementationOnce(
      () =>
        new Promise<DetalleSesionCaja>((resolve) => {
          resolveClose = resolve;
        })
    );

    await user.click(screen.getByRole('button', { name: 'Revisar cierre' }));
    const confirmModal = await screen.findByRole('dialog', { name: 'Confirmar cierre de caja' });
    const confirmBtn = within(confirmModal).getByRole('button', { name: 'Confirmar cierre' });

    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(cajaService.cerrarCaja).toHaveBeenCalledTimes(1);
    });

    isClosedNow = true;
    resolveClose({
      ...data.detalleCerrada,
      sesion: {
        ...data.estado.sesion!,
        estado: 'CERRADA',
        fechaCierre: '2026-12-31T18:00:00-05:00',
        totalEfectivoEsperado: 125,
        totalContadoEfectivo: 0,
        diferenciaEfectivo: -125,
        resultadoCuadre: 'FALTANTE',
      },
      resultadoCuadre: 'FALTANTE',
    });

    expect(await screen.findByText(/Cierre confirmado · Sesión #2/i)).toBeTruthy();
    expect(await screen.findByRole('heading', { name: 'Abrir caja' })).toBeTruthy();
  });

  it('invalida la confirmación del arqueo y exige nueva revisión cuando cambia el efectivo esperado', async () => {
    const user = userEvent.setup();
    const data = buildOpenSession();
    let currentResumen = data.resumen;

    vi.mocked(cajaService.obtenerCajaActual).mockResolvedValue(data.estado);
    vi.mocked(cajaService.obtenerResumenCajaActual).mockImplementation(async () => currentResumen);
    vi.mocked(cajaService.listarMisSesionesCaja).mockResolvedValue(data.sesiones);

    render(
      <MemoryRouter initialEntries={['/cajero/mi-caja']}>
        <MiCajaPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('Sesión #2')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Realizar arqueo' }));
    await user.clear(screen.getByLabelText('Cantidad de Billete $100.00'));
    await user.type(screen.getByLabelText('Cantidad de Billete $100.00'), '1');
    await user.clear(screen.getByLabelText('Cantidad de Billete $20.00'));
    await user.type(screen.getByLabelText('Cantidad de Billete $20.00'), '1');
    await user.clear(screen.getByLabelText('Cantidad de Billete $5.00'));
    await user.type(screen.getByLabelText('Cantidad de Billete $5.00'), '1');

    // Confirmar conteo exacto ($125) -> CUADRADA y Revisar cierre habilitado
    await user.click(
      screen.getByLabelText(/Confirmo que terminé de contar físicamente todas las denominaciones/i)
    );
    expect(screen.getByText('CUADRADA')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Revisar cierre' }) as HTMLButtonElement).disabled).toBe(
      false
    );

    // Llega una nueva venta en efectivo de $20 -> esperado cambia a $145 y movimientos a 6
    currentResumen = {
      ...data.resumen,
      resumenFinanciero: {
        ...data.resumen.resumenFinanciero,
        totalVentasEfectivo: 70,
        cantidadVentasEfectivo: 3,
        totalIngresosEfectivo: 95,
        totalEfectivoEsperado: 145,
        cantidadMovimientos: 6,
      },
    };

    await user.click(screen.getByRole('button', { name: 'Actualizar' }));

    // Debe invalidar la confirmación previa, mostrar aviso y bloquear Revisar cierre hasta reconfirmar
    expect(await screen.findByText(/El efectivo esperado se actualizó/i)).toBeTruthy();
    expect(screen.getByText('En proceso')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Revisar cierre' }) as HTMLButtonElement).disabled).toBe(
      true
    );
  });

  it('permite abrir caja cuando está cerrada y muestra errores de API', async () => {
    const user = userEvent.setup();

    vi.mocked(cajaService.obtenerCajaActual).mockResolvedValue({
      tieneCajaAbierta: false,
      sesion: null,
    });
    vi.mocked(cajaService.listarMisSesionesCaja).mockResolvedValue([]);
    vi.mocked(cajaService.abrirCaja).mockRejectedValueOnce(
      new ApiError(409, 'Ya existe una caja abierta para tu usuario.')
    );

    render(
      <MemoryRouter initialEntries={['/cajero/mi-caja']}>
        <MiCajaPage />
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'Abrir caja' })).toBeTruthy();
    const montoInput = screen.getByLabelText('Fondo inicial (USD)');
    await user.type(montoInput, '50.00');
    await user.click(screen.getByRole('button', { name: 'Abrir caja' }));

    expect(await screen.findByText('Confirmar apertura de caja')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Confirmar apertura' }));

    expect(await screen.findByText('Ya existe una caja abierta para tu usuario.')).toBeTruthy();
    expect(cajaService.abrirCaja).toHaveBeenCalledWith({ montoInicial: 50 });
  });

  it('permite cambiar a Historial de cajas, filtrar, abrir detalle histórico en modal y manejar error de API', async () => {
    const user = userEvent.setup();
    const data = buildOpenSession();

    vi.mocked(cajaService.obtenerCajaActual).mockResolvedValue(data.estado);
    vi.mocked(cajaService.obtenerResumenCajaActual).mockResolvedValue(data.resumen);
    vi.mocked(cajaService.listarMisSesionesCaja).mockResolvedValue(data.sesiones);
    vi.mocked(cajaService.obtenerDetalleMiSesionCaja)
      .mockResolvedValueOnce(data.detalleCerrada)
      .mockRejectedValueOnce(new ApiError(500, 'No se pudo consultar el detalle histórico.'));

    render(
      <MemoryRouter initialEntries={['/cajero/mi-caja']}>
        <MiCajaPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('Sesión #2')).toBeTruthy();

    await user.click(screen.getByRole('tab', { name: /Historial de cajas \(2\)/i }));
    expect(await screen.findByRole('heading', { name: 'Historial de cajas (2)' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Cerradas' }));
    expect(screen.getByRole('heading', { name: 'Historial de cajas (1)' })).toBeTruthy();
    expect(screen.getByText('#1')).toBeTruthy();
    expect(screen.queryByText('#2')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Ver detalle' }));
    const detailModal = await screen.findByRole('dialog', { name: 'Detalle de sesión #1' });
    expect(await within(detailModal).findByText('Turno cuadrado sin novedad')).toBeTruthy();
    expect(within(detailModal).getByText('Resumen financiero del turno')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Detalle de sesión #1' })).toBeNull();
    });

    await user.click(screen.getByRole('button', { name: 'Ver detalle' }));
    const errModal = await screen.findByRole('dialog', { name: 'Detalle de sesión #1' });
    expect(
      await within(errModal).findByText('No se pudo consultar el detalle histórico.')
    ).toBeTruthy();
    await user.click(within(errModal).getByRole('button', { name: 'Cerrar detalle de sesión' }));
    expect(screen.queryByRole('dialog', { name: 'Detalle de sesión #1' })).toBeNull();
  });
});
