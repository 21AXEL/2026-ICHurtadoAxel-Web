import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExistenciasPage, type ExistenciasMode } from '../ExistenciasPage';
import * as catalogoService from '../../services/catalogoService';
import * as inventarioService from '../../services/inventarioService';
import type { CategoriaItem } from '../../types/catalogo';
import type { ExistenciaVarianteItem, MovimientoInventarioItem } from '../../types/inventario';

vi.mock('../../services/catalogoService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/catalogoService')>();
  return {
    ...actual,
    listarCategorias: vi.fn(),
  };
});

vi.mock('../../services/inventarioService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/inventarioService')>();
  return {
    ...actual,
    listarExistencias: vi.fn(),
    listarMovimientosInventario: vi.fn(),
  };
});

function buildCategorias(): CategoriaItem[] {
  return [
    { id: 1, nombre: 'Calzado', prefijoSku: 'CAL', activa: true },
    { id: 2, nombre: 'Hogar', prefijoSku: 'HOG', activa: true },
  ];
}

function buildExistencias(): ExistenciaVarianteItem[] {
  return [
    {
      varianteId: 10,
      productoId: 1,
      productoNombre: 'Zapatos deportivos negros',
      categoriaId: 1,
      categoriaNombre: 'Calzado',
      sku: 'ZAP-NEG-39',
      atributo: 'Negro / Talla 39',
      precioMinorista: 25,
      precioMayorista: 21,
      stockFisico: 10,
      stockReservado: 3,
      stockDisponible: 7,
      varianteActiva: true,
      productoActivo: true,
    },
    {
      varianteId: 11,
      productoId: 2,
      productoNombre: 'Ventilador de mesa',
      categoriaId: 2,
      categoriaNombre: 'Hogar',
      sku: 'HOG-000001',
      atributo: 'Estándar',
      precioMinorista: 35,
      precioMayorista: 30,
      stockFisico: 2,
      stockReservado: 2,
      stockDisponible: 0,
      varianteActiva: true,
      productoActivo: true,
    },
    {
      varianteId: 12,
      productoId: 3,
      productoNombre: 'Botín descatalogado',
      categoriaId: 1,
      categoriaNombre: 'Calzado',
      sku: 'CAL-000009',
      atributo: 'Café / Talla 40',
      precioMinorista: 40,
      precioMayorista: 34,
      stockFisico: 0,
      stockReservado: 0,
      stockDisponible: 0,
      varianteActiva: false,
      productoActivo: true,
    },
  ];
}

function buildMovimientos(): MovimientoInventarioItem[] {
  return [
    {
      movimientoId: 501,
      varianteId: 10,
      sku: 'ZAP-NEG-39',
      productoNombre: 'Zapatos deportivos negros',
      categoriaNombre: 'Calzado',
      atributo: 'Negro / Talla 39',
      tipoAjuste: 'ENTRADA',
      cantidadAjuste: 10,
      stockAnterior: 0,
      stockNuevo: 10,
      stockReservado: 3,
      stockDisponible: 7,
      motivo: 'Ingreso inicial bodega',
      usuarioId: 3,
      usuarioUsername: 'inventario.prueba',
      usuarioNombre: 'Encargado Inventario',
      fecha: '2026-12-28T09:00:00-05:00',
    },
    {
      movimientoId: 502,
      varianteId: 11,
      sku: 'HOG-000001',
      productoNombre: 'Ventilador de mesa',
      categoriaNombre: 'Hogar',
      atributo: 'Estándar',
      tipoAjuste: 'BAJA_DANO',
      cantidadAjuste: -1,
      stockAnterior: 3,
      stockNuevo: 2,
      stockReservado: 2,
      stockDisponible: 0,
      motivo: 'Rejilla doblada en traslado',
      usuarioId: 3,
      usuarioUsername: 'inventario.prueba',
      usuarioNombre: 'Encargado Inventario',
      fecha: '2026-12-29T14:30:00-05:00',
    },
  ];
}

function renderExistencias(mode: ExistenciasMode) {
  const initialRoute = mode === 'gerente' ? '/admin/inventario' : '/inventario/existencias';
  return render(
    <MemoryRouter initialEntries={[initialRoute]}>
      <Routes>
        <Route path="/inventario/existencias" element={<ExistenciasPage mode={mode} />} />
        <Route path="/admin/inventario" element={<ExistenciasPage mode={mode} />} />
        <Route path="/inventario/entradas" element={<div>Pantalla Entradas</div>} />
        <Route path="/inventario/correcciones" element={<div>Pantalla Correcciones</div>} />
        <Route path="/inventario/bajas" element={<div>Pantalla Bajas</div>} />
        <Route path="/login" element={<div>Pantalla Login</div>} />
      </Routes>
    </MemoryRouter>
  );
}

describe('ExistenciasPage — optimización con pestañas para Inventario y preservación del Gerente (Fase 9D.3E.4)', () => {
  let existenciasData: ExistenciaVarianteItem[];
  let movimientosData: MovimientoInventarioItem[];

  beforeEach(() => {
    existenciasData = buildExistencias();
    movimientosData = buildMovimientos();

    vi.mocked(catalogoService.listarCategorias).mockResolvedValue(buildCategorias());
    vi.mocked(inventarioService.listarExistencias).mockImplementation(async (params) => {
      return existenciasData
        .filter((item) => !params?.categoriaId || item.categoriaId === params.categoriaId)
        .filter((item) => !params?.soloActivas || (item.varianteActiva && item.productoActivo))
        .filter((item) => !params?.soloConStock || item.stockDisponible > 0)
        .filter((item) => {
          const q = params?.q?.trim().toLowerCase() ?? '';
          if (!q) return true;
          return (
            item.productoNombre.toLowerCase().includes(q) ||
            item.sku.toLowerCase().includes(q) ||
            item.atributo.toLowerCase().includes(q) ||
            item.categoriaNombre.toLowerCase().includes(q)
          );
        })
        .map((item) => ({ ...item }));
    });

    vi.mocked(inventarioService.listarMovimientosInventario).mockImplementation(async (params) => {
      return movimientosData
        .filter((m) => !params?.tipoAjuste || m.tipoAjuste === params.tipoAjuste)
        .filter((m) => !params?.varianteId || m.varianteId === params.varianteId)
        .filter((m) => {
          const q = params?.q?.trim().toLowerCase() ?? '';
          if (!q) return true;
          return (
            m.productoNombre.toLowerCase().includes(q) ||
            m.sku.toLowerCase().includes(q) ||
            m.motivo.toLowerCase().includes(q)
          );
        })
        .slice(0, params?.limite ?? 25)
        .map((m) => ({ ...m }));
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('en modo inventario separa Existencias e Historial en pestañas, muestra físico/reservado/disponible y filtros sin precios ni controles de Gerente', async () => {
    const user = userEvent.setup();
    renderExistencias('inventario');

    // Tabla de Existencias visible sin historial apilado debajo
    expect(await screen.findByText('Zapatos deportivos negros')).toBeTruthy();
    expect(screen.getByText('Ventilador de mesa')).toBeTruthy();
    expect(screen.getByText('Disponible = Físico − Reservado')).toBeTruthy();
    expect(screen.queryByText('Ingreso inicial bodega')).toBeNull();

    // Accesos rápidos del Encargado de inventario presentes; botones administrativos del Gerente ausentes
    expect(screen.getByRole('link', { name: 'Entradas' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Correcciones' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Bajas' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Entrada' })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Minorista' })).toBeNull();

    // Valores correctos de Físico, Reservado y Disponible (incluido producto sin stock disponible = 0)
    const zapRow = screen.getByText('Zapatos deportivos negros').closest('tr')!;
    expect(within(zapRow).getByText('10')).toBeTruthy();
    expect(within(zapRow).getByText('3')).toBeTruthy();
    expect(within(zapRow).getByText('7')).toBeTruthy();
    expect(within(zapRow).queryByRole('spinbutton')).toBeNull();

    const ventRow = screen.getByText('Ventilador de mesa').closest('tr')!;
    expect(within(ventRow).getByText('0')).toBeTruthy();
    expect(within(ventRow).getByText('0').classList.contains('stock-empty')).toBe(true);

    // Filtros: búsqueda, categoría, solo activas y con stock disponible
    await user.click(screen.getByLabelText('Con stock disponible'));
    await waitFor(() => {
      expect(screen.queryByText('Ventilador de mesa')).toBeNull();
    });
    expect(screen.getByText('Zapatos deportivos negros')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Limpiar' }));
    expect(await screen.findByText('Ventilador de mesa')).toBeTruthy();

    await user.selectOptions(screen.getByLabelText('Filtrar por categoría'), '2');
    await waitFor(() => {
      expect(screen.queryByText('Zapatos deportivos negros')).toBeNull();
    });
    expect(screen.getByText('Ventilador de mesa')).toBeTruthy();
    await user.selectOptions(screen.getByLabelText('Filtrar por categoría'), '');
    expect(await screen.findByText('Zapatos deportivos negros')).toBeTruthy();

    // Cambio repetido entre pestañas Existencias <-> Historial sin errores de hooks
    for (let i = 0; i < 2; i++) {
      await user.click(screen.getByRole('tab', { name: 'Historial de movimientos' }));
      expect(await screen.findByText('Ingreso inicial bodega')).toBeTruthy();
      expect(screen.getByText('Rejilla doblada en traslado')).toBeTruthy();
      expect(screen.queryByRole('columnheader', { name: 'Stock físico' })).toBeNull();

      await user.click(screen.getByRole('tab', { name: 'Existencias' }));
      expect(await screen.findByText('Zapatos deportivos negros')).toBeTruthy();
    }
  });

  it('en modo gerente conserva precios, formularios administrativos de Entrada/Corrección/Baja y pestaña de Historial', async () => {
    const user = userEvent.setup();
    renderExistencias('gerente');

    expect(await screen.findByText('Zapatos deportivos negros')).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Minorista' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Mayorista' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Entradas' })).toBeNull();

    // Cambiar primero a Historial de movimientos
    await user.click(screen.getByRole('tab', { name: 'Historial de movimientos' }));
    expect(await screen.findByText('Ingreso inicial bodega')).toBeTruthy();

    // Pulsar «Entrada» desde el encabezado devuelve automáticamente a Existencias y abre el formulario administrativo
    await user.click(screen.getByRole('button', { name: 'Entrada' }));
    expect(await screen.findByRole('heading', { name: 'Registrar entrada' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Acción' })).toBeTruthy();

    // Cambiar a Corrección y luego a Baja por daños
    await user.click(screen.getByRole('button', { name: 'Corrección' }));
    expect(
      await screen.findByRole('heading', { name: 'Corrección por conteo físico' })
    ).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Baja por daños' }));
    expect(await screen.findByRole('heading', { name: 'Registrar baja por daño' })).toBeTruthy();

    // Ocultar baja restaura tabla limpia
    await user.click(screen.getByRole('button', { name: 'Ocultar baja' }));
    expect(screen.queryByRole('heading', { name: 'Registrar baja por daño' })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Acción' })).toBeNull();
  });
});

