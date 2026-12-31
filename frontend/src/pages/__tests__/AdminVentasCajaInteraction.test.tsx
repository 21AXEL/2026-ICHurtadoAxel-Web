import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminVentasCajaPage } from '../AdminVentasCajaPage';
import { ApiError } from '../../services/apiClient';
import * as cajaService from '../../services/cajaService';
import * as usuarioService from '../../services/usuarioService';
import * as ventaService from '../../services/ventaService';
import type { DetalleSesionCaja, SesionCajaItem } from '../../types/caja';
import type { UsuarioItem } from '../../types/usuario';
import type { VentaItem } from '../../types/venta';
import { formatUsd } from '../../utils/productPresentation';

vi.mock('../../services/usuarioService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/usuarioService')>();
  return {
    ...actual,
    listarUsuarios: vi.fn(),
  };
});

vi.mock('../../services/cajaService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/cajaService')>();
  return {
    ...actual,
    listarSesionesCajaSupervision: vi.fn(),
    obtenerDetalleSesionSupervision: vi.fn(),
  };
});

vi.mock('../../services/ventaService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/ventaService')>();
  return {
    ...actual,
    listarVentasSupervision: vi.fn(),
    obtenerVentaPorId: vi.fn(),
  };
});

function buildFixture() {
  const usuarios: UsuarioItem[] = [
    {
      id: 1,
      username: 'admin',
      nombreCompleto: 'Gerente Principal',
      rol: 'ADMINISTRADOR',
      activo: true,
      creadoEn: '2026-12-01T08:00:00-05:00',
    },
    {
      id: 2,
      username: 'esme',
      nombreCompleto: 'Esmeralda Cajera',
      rol: 'CAJERO',
      activo: true,
      creadoEn: '2026-12-01T08:00:00-05:00',
    },
    {
      id: 3,
      username: 'inv',
      nombreCompleto: 'Encargado Inv',
      rol: 'ENCARGADO_INVENTARIO',
      activo: true,
      creadoEn: '2026-12-01T08:00:00-05:00',
    },
  ];

  const sesiones: SesionCajaItem[] = [
    {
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
    },
    {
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
      observacionCierre: 'Turno cerrado sin novedad',
    },
  ];

  const ventas: VentaItem[] = [
    {
      id: 10,
      numeroComprobante: 'VTA-000001',
      sesionCajaId: 1,
      usuarioId: 2,
      usuarioUsername: 'esme',
      usuarioNombre: 'Esmeralda Cajera',
      clienteId: 1,
      clienteIdentificacion: '9999999999999',
      clienteNombre: 'Consumidor Final',
      clienteTelefono: null,
      clienteEsConsumidorFinal: true,
      fecha: '2026-12-30T10:15:00-05:00',
      total: 50,
      medioPago: 'EFECTIVO',
      montoRecibido: 50,
      vuelto: 0,
      referenciaPago: null,
      movimientoCajaId: 101,
      detalles: [
        {
          id: 1,
          varianteId: 1,
          sku: 'ZAP-NEG-39',
          productoNombre: 'Zapatos deportivos negros',
          categoriaNombre: 'Calzado',
          atributo: 'Negro / Talla 39',
          cantidad: 2,
          tarifaAplicada: 'MINORISTA',
          precioUnitario: 25,
          subtotal: 50,
        },
      ],
    },
    {
      id: 11,
      numeroComprobante: 'VTA-000002',
      sesionCajaId: 2,
      usuarioId: 2,
      usuarioUsername: 'esme',
      usuarioNombre: 'Esmeralda Cajera',
      clienteId: 2,
      clienteIdentificacion: '0801112223',
      clienteNombre: 'María López',
      clienteTelefono: '0991112223',
      clienteEsConsumidorFinal: false,
      fecha: '2026-12-31T09:30:00-05:00',
      total: 42,
      medioPago: 'TRANSFERENCIA',
      montoRecibido: null,
      vuelto: null,
      referenciaPago: 'PICH-998877',
      movimientoCajaId: 102,
      detalles: [
        {
          id: 2,
          varianteId: 1,
          sku: 'ZAP-NEG-39',
          productoNombre: 'Zapatos deportivos negros',
          categoriaNombre: 'Calzado',
          atributo: 'Negro / Talla 39',
          cantidad: 2,
          tarifaAplicada: 'MAYORISTA',
          precioUnitario: 21,
          subtotal: 42,
        },
      ],
    },
  ];

  const detalleSesion1: DetalleSesionCaja = {
    sesion: sesiones[1],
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

  return { usuarios, sesiones, ventas, detalleSesion1 };
}

describe('AdminVentasCajaPage — Supervisión compacta de Ventas y Caja (Fase 9D.3C)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renderiza dos pestañas, lista ventas y sesiones, abre/cierra modales de comprobante y detalle, y aplica filtros', async () => {
    const user = userEvent.setup();
    const { usuarios, sesiones, ventas, detalleSesion1 } = buildFixture();

    vi.mocked(usuarioService.listarUsuarios).mockResolvedValue(usuarios);
    vi.mocked(cajaService.listarSesionesCajaSupervision).mockImplementation(async (params) => {
      if (params?.estado) {
        return sesiones.filter((s) => s.estado === params.estado);
      }
      return sesiones;
    });
    vi.mocked(ventaService.listarVentasSupervision).mockImplementation(async (params) => {
      if (params?.sesionCajaId) {
        return ventas.filter((v) => v.sesionCajaId === params.sesionCajaId);
      }
      return ventas;
    });
    vi.mocked(ventaService.obtenerVentaPorId).mockResolvedValue(ventas[1]);
    vi.mocked(cajaService.obtenerDetalleSesionSupervision).mockResolvedValue(detalleSesion1);

    render(
      <MemoryRouter initialEntries={['/admin/ventas-caja']}>
        <AdminVentasCajaPage />
      </MemoryRouter>
    );

    // 1. Pestaña inicial: Ventas
    expect(await screen.findByText('VTA-000001')).toBeTruthy();
    expect(screen.getByText('VTA-000002')).toBeTruthy();
    expect(screen.getByText('María López')).toBeTruthy();
    expect(screen.getByText(formatUsd(92))).toBeTruthy(); // Total listado (50 + 42)
    expect(screen.queryByRole('button', { name: /Cerrar caja/i })).toBeNull();

    // 2. Filtrar ventas por sesión de caja #2 -> llama backend con sesionCajaId=2
    await user.selectOptions(screen.getByLabelText('Filtrar ventas por sesión de caja'), '2');
    await waitFor(() => {
      expect(screen.queryByText('VTA-000001')).toBeNull();
    });
    expect(screen.getByText('VTA-000002')).toBeTruthy();

    // 3. Abrir comprobante en modal compacto y cerrarlo con Escape
    await user.click(screen.getByRole('button', { name: 'Ver comprobante' }));
    const compModal = await screen.findByRole('dialog', { name: 'Comprobante VTA-000002' });
    expect(within(compModal).getByText('ZAP-NEG-39')).toBeTruthy();
    expect(within(compModal).getAllByText('PICH-998877').length).toBeGreaterThanOrEqual(1);

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Comprobante VTA-000002' })).toBeNull();
    });

    // 3b. Error de API al abrir comprobante se muestra dentro del modal sin romper la vista
    vi.mocked(ventaService.obtenerVentaPorId).mockRejectedValueOnce(
      new ApiError(500, 'No se pudo cargar el comprobante.')
    );
    await user.click(screen.getByRole('button', { name: 'Ver comprobante' }));
    const errCompModal = await screen.findByRole('dialog', { name: 'Comprobante de venta #11' });
    expect(await within(errCompModal).findByText('No se pudo cargar el comprobante.')).toBeTruthy();
    await user.click(
      within(errCompModal).getByRole('button', { name: 'Cerrar comprobante de venta' })
    );
    expect(screen.queryByRole('dialog', { name: 'Comprobante de venta #11' })).toBeNull();

    // 4. Cambiar a pestaña Sesiones de caja y aplicar filtro de estado CERRADA
    await user.click(screen.getByRole('tab', { name: /Sesiones de caja/i }));
    expect(await screen.findByRole('heading', { name: /Sesiones de caja \(2\)/i })).toBeTruthy();
    expect(screen.getByText('#2')).toBeTruthy();
    expect(screen.getByText('#1')).toBeTruthy();

    await user.selectOptions(screen.getByLabelText('Filtrar por estado de sesión'), 'CERRADA');
    await waitFor(() => {
      expect(screen.queryByText('#2')).toBeNull();
    });
    expect(screen.getByText('#1')).toBeTruthy();

    // 5. Abrir detalle de sesión en modal compacto y cerrarlo con botón X
    await user.click(screen.getByRole('button', { name: 'Ver detalle' }));
    const sesionModal = await screen.findByRole('dialog', { name: 'Detalle de sesión #1' });
    expect(await within(sesionModal).findByText('Turno cerrado sin novedad')).toBeTruthy();
    expect(within(sesionModal).getByText('Resumen financiero del turno')).toBeTruthy();

    await user.click(within(sesionModal).getByRole('button', { name: 'Cerrar detalle de sesión' }));
    expect(screen.queryByRole('dialog', { name: 'Detalle de sesión #1' })).toBeNull();
  });

  it('maneja estados vacíos y errores de API en listados y modales sin errores de hooks', async () => {
    const user = userEvent.setup();

    vi.mocked(usuarioService.listarUsuarios).mockResolvedValue([]);
    vi.mocked(ventaService.listarVentasSupervision).mockResolvedValue([]);
    vi.mocked(cajaService.listarSesionesCajaSupervision).mockRejectedValue(
      new ApiError(500, 'Error temporal consultando sesiones.')
    );

    render(
      <MemoryRouter initialEntries={['/admin/ventas-caja']}>
        <AdminVentasCajaPage />
      </MemoryRouter>
    );

    // Estado vacío en Ventas
    expect(
      await screen.findByText('No existen ventas registradas con los filtros seleccionados.')
    ).toBeTruthy();

    // Cambiar a Sesiones de caja -> muestra error de API y estado vacío limpiamente
    await user.click(screen.getByRole('tab', { name: /Sesiones de caja/i }));
    expect(await screen.findByText('Error temporal consultando sesiones.')).toBeTruthy();
    expect(
      screen.getByText('No existen sesiones de caja con los filtros seleccionados.')
    ).toBeTruthy();

    // Volver a Ventas sin errores de hooks
    await user.click(screen.getByRole('tab', { name: /Ventas/i }));
    expect(
      screen.getByText('No existen ventas registradas con los filtros seleccionados.')
    ).toBeTruthy();
  });
});
