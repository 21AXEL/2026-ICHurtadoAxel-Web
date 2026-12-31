import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { CorreccionesInventarioPage } from '../CorreccionesInventarioPage';
import { ApiError } from '../../services/apiClient';
import * as inventarioService from '../../services/inventarioService';
import type { ExistenciaVarianteItem, MovimientoInventarioItem } from '../../types/inventario';

vi.mock('../../services/inventarioService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/inventarioService')>();
  return {
    ...actual,
    listarExistencias: vi.fn(),
    listarMovimientosInventario: vi.fn(),
    registrarCorreccionInventario: vi.fn(),
  };
});

function buildInitialExistencias(): ExistenciaVarianteItem[] {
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
      stockFisico: 10,
      stockReservado: 0,
      stockDisponible: 10,
      varianteActiva: true,
      productoActivo: true,
    },
  ];
}

function buildInitialMovimientos(): MovimientoInventarioItem[] {
  return [
    {
      movimientoId: 201,
      varianteId: 10,
      sku: 'ZAP-NEG-39',
      productoNombre: 'Zapatos deportivos negros',
      categoriaNombre: 'Calzado',
      atributo: 'Negro / Talla 39',
      tipoAjuste: 'AJUSTE_CORRECCION',
      cantidadAjuste: -1,
      stockAnterior: 11,
      stockNuevo: 10,
      stockReservado: 3,
      stockDisponible: 7,
      motivo: 'Conteo físico inicial de vitrina',
      usuarioId: 3,
      usuarioUsername: 'inventario.prueba',
      usuarioNombre: 'Encargado Inventario',
      fecha: '2026-12-29T10:00:00-05:00',
    },
  ];
}

function renderCorreccionesApp() {
  return render(
    <MemoryRouter initialEntries={['/inventario/correcciones']}>
      <Routes>
        <Route path="/inventario/correcciones" element={<CorreccionesInventarioPage />} />
        <Route path="/inventario/existencias" element={<div>Pantalla Existencias</div>} />
        <Route path="/login" element={<div>Pantalla Login</div>} />
      </Routes>
    </MemoryRouter>
  );
}

describe('CorreccionesInventarioPage + RegistrarCorreccionModal — diseño compacto e integridad (Fase 9D.3E.2)', () => {
  let existenciasState: ExistenciaVarianteItem[];
  let movimientosState: MovimientoInventarioItem[];
  let windowConfirmSpy: MockInstance<(message?: string) => boolean>;

  beforeEach(() => {
    existenciasState = buildInitialExistencias();
    movimientosState = buildInitialMovimientos();

    vi.mocked(inventarioService.listarExistencias).mockImplementation(async () =>
      existenciasState.map((item) => ({ ...item }))
    );

    vi.mocked(inventarioService.listarMovimientosInventario).mockImplementation(async (params) => {
      return movimientosState
        .filter((m) => !params?.tipoAjuste || m.tipoAjuste === params.tipoAjuste)
        .filter((m) => !params?.varianteId || m.varianteId === params.varianteId)
        .filter(
          (m) =>
            !params?.q ||
            m.productoNombre.toLowerCase().includes(params.q.toLowerCase()) ||
            m.sku.toLowerCase().includes(params.q.toLowerCase()) ||
            m.motivo.toLowerCase().includes(params.q.toLowerCase())
        )
        .slice(0, params?.limite ?? 25)
        .map((m) => ({ ...m }));
    });

    windowConfirmSpy = vi.spyOn(window, 'confirm').mockImplementation(() => {
      throw new Error('window.confirm no debe invocarse en Correcciones de inventario');
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renderiza sin formulario lateral, cambia entre Productos e Historial, filtra y abre el modal desde el botón principal y desde una fila', async () => {
    const user = userEvent.setup();
    renderCorreccionesApp();

    // 1. Pantalla principal sin formulario lateral permanente
    expect(await screen.findByText('Zapatos deportivos negros')).toBeTruthy();
    expect(screen.getByText('Ventilador de mesa')).toBeTruthy();
    expect(screen.queryByLabelText('Stock físico contado')).toBeNull();

    // 3. Búsqueda y filtro por categoría
    await user.type(screen.getByLabelText('Buscar variantes para corrección'), 'HOG-000001');
    expect(screen.queryByText('Zapatos deportivos negros')).toBeNull();
    expect(screen.getByText('Ventilador de mesa')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Limpiar' }));
    expect(screen.getByText('Zapatos deportivos negros')).toBeTruthy();

    await user.selectOptions(screen.getByLabelText('Filtrar por categoría'), '1');
    expect(screen.queryByText('Ventilador de mesa')).toBeNull();
    await user.selectOptions(screen.getByLabelText('Filtrar por categoría'), '');
    expect(screen.getByText('Ventilador de mesa')).toBeTruthy();

    // 2. Cambio a Historial de correcciones
    await user.click(screen.getByRole('tab', { name: 'Historial de correcciones' }));
    expect(await screen.findByText('Conteo físico inicial de vitrina')).toBeTruthy();
    expect(screen.getByText('Encargado Inventario')).toBeTruthy();

    await user.click(screen.getByRole('tab', { name: 'Productos' }));
    expect(await screen.findByText('Zapatos deportivos negros')).toBeTruthy();

    // 4. Modal abierto desde «+ Registrar corrección» con buscador sin flex-basis artificial y SVG 16x16
    await user.click(screen.getByRole('button', { name: '+ Registrar corrección' }));
    const generalDialog = await screen.findByRole('dialog', { name: 'Registrar corrección' });
    const searchInput = within(generalDialog).getByLabelText('Buscar variante');
    const searchWrap = searchInput.parentElement as HTMLElement;
    expect(searchWrap.classList.contains('inv-modal-search-wrap')).toBe(true);
    expect(searchWrap.classList.contains('emp-search-wrap')).toBe(false);
    const searchSvg = searchWrap.querySelector('svg');
    expect(searchSvg?.getAttribute('width')).toBe('16');
    expect(searchSvg?.getAttribute('height')).toBe('16');

    await user.selectOptions(within(generalDialog).getByLabelText('Producto / variante'), '10');
    expect(within(generalDialog).getByText('ZAP-NEG-39')).toBeTruthy();

    // 15. Cancelación con cambios sin guardar -> ConfirmDiscardChangesModal (nunca window.confirm)
    await user.type(within(generalDialog).getByLabelText('Stock físico contado'), '12');
    await user.click(within(generalDialog).getByRole('button', { name: 'Cancelar' }));
    const discardModal = await screen.findByRole('alertdialog');
    await user.click(within(discardModal).getByRole('button', { name: 'Seguir editando' }));
    expect(
      (within(generalDialog).getByLabelText('Stock físico contado') as HTMLInputElement).value
    ).toBe('12');

    await user.click(within(generalDialog).getByRole('button', { name: 'Cancelar' }));
    const discardModal2 = await screen.findByRole('alertdialog');
    await user.click(within(discardModal2).getByRole('button', { name: 'Descartar cambios' }));
    expect(screen.queryByRole('dialog', { name: 'Registrar corrección' })).toBeNull();
    expect(inventarioService.registrarCorreccionInventario).not.toHaveBeenCalled();

    // 5. Modal abierto desde botón Corregir de una fila concreta (preseleccionado)
    const zapatoRow = screen.getByText('Zapatos deportivos negros').closest('tr')!;
    await user.click(within(zapatoRow).getByRole('button', { name: 'Corregir' }));
    const rowDialog = await screen.findByRole('dialog', { name: 'Registrar corrección' });
    expect(within(rowDialog).getByText('ZAP-NEG-39')).toBeTruthy();
    expect(within(rowDialog).queryByLabelText('Producto / variante')).toBeNull();
    await user.click(within(rowDialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog', { name: 'Registrar corrección' })).toBeNull();
    expect(windowConfirmSpy).not.toHaveBeenCalled();
  });

  it('valida diferencia cero, stock inferior al reservado y motivo obligatorio; aplica corrección positiva y negativa en dos pasos con bloqueo contra doble envío y actualización', async () => {
    const user = userEvent.setup();
    renderCorreccionesApp();

    // Abrir sobre ZAP-NEG-39 (Físico: 10, Reservado: 3, Disponible: 7)
    const zapatoRow = (await screen.findByText('Zapatos deportivos negros')).closest('tr')!;
    await user.click(within(zapatoRow).getByRole('button', { name: 'Corregir' }));
    const dialog = await screen.findByRole('dialog', { name: 'Registrar corrección' });

    // 9. Stock contado inferior al reservado (2 < 3) rechazado
    await user.type(within(dialog).getByLabelText('Stock físico contado'), '2');
    expect(
      within(dialog).getByText(/es menor al stock reservado/i)
    ).toBeTruthy();
    await user.type(within(dialog).getByLabelText('Motivo de la corrección'), 'Conteo físico');
    await user.click(within(dialog).getByRole('button', { name: 'Revisar corrección' }));
    expect(
      await within(dialog).findByText(/no puede ser inferior al stock reservado actual \(3\)/i)
    ).toBeTruthy();

    // 8. Diferencia cero (10 == 10) rechazada
    await user.clear(within(dialog).getByLabelText('Stock físico contado'));
    await user.type(within(dialog).getByLabelText('Stock físico contado'), '10');
    expect(within(dialog).getByText('Sin cambios')).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Revisar corrección' }));
    expect(
      await within(dialog).findByText(/no existe diferencia para corregir/i)
    ).toBeTruthy();

    // 10. Motivo obligatorio rechazado si está vacío
    await user.clear(within(dialog).getByLabelText('Stock físico contado'));
    await user.type(within(dialog).getByLabelText('Stock físico contado'), '8');
    expect(within(dialog).getByText('-2 unidades')).toBeTruthy();
    await user.clear(within(dialog).getByLabelText('Motivo de la corrección'));
    await user.click(within(dialog).getByRole('button', { name: 'Revisar corrección' }));
    expect(
      await within(dialog).findByText(
        'El motivo de la corrección es obligatorio (entre 3 y 250 caracteres).'
      )
    ).toBeTruthy();
    expect(inventarioService.registrarCorreccionInventario).not.toHaveBeenCalled();

    // 7, 12, 13 & 16. Corrección negativa (10 -> 8, -2 unidades) en dos pasos + bloqueo contra doble envío
    await user.type(
      within(dialog).getByLabelText('Motivo de la corrección'),
      'Merma detectada en conteo semanal'
    );
    await user.click(within(dialog).getByRole('button', { name: 'Revisar corrección' }));

    const confirmDialog = await screen.findByRole('dialog', {
      name: 'Confirmar corrección de inventario',
    });
    expect(within(confirmDialog).getByText('-2 unidades')).toBeTruthy();
    expect(within(confirmDialog).getByText('Merma detectada en conteo semanal')).toBeTruthy();
    expect(inventarioService.registrarCorreccionInventario).not.toHaveBeenCalled();

    let resolvePost!: (val: MovimientoInventarioItem) => void;
    const pendingPost = new Promise<MovimientoInventarioItem>((resolve) => {
      resolvePost = resolve;
    });
    vi.mocked(inventarioService.registrarCorreccionInventario).mockReturnValueOnce(pendingPost);

    const confirmBtn = within(confirmDialog).getByRole('button', { name: 'Confirmar corrección' });
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);
    expect(inventarioService.registrarCorreccionInventario).toHaveBeenCalledTimes(1);
    expect(inventarioService.registrarCorreccionInventario).toHaveBeenCalledWith({
      varianteId: 10,
      stockFisicoContado: 8,
      motivo: 'Merma detectada en conteo semanal',
    });

    existenciasState[0] = {
      ...existenciasState[0],
      stockFisico: 8,
      stockDisponible: 5,
    };
    const negResult: MovimientoInventarioItem = {
      movimientoId: 202,
      varianteId: 10,
      sku: 'ZAP-NEG-39',
      productoNombre: 'Zapatos deportivos negros',
      categoriaNombre: 'Calzado',
      atributo: 'Negro / Talla 39',
      tipoAjuste: 'AJUSTE_CORRECCION',
      cantidadAjuste: -2,
      stockAnterior: 10,
      stockNuevo: 8,
      stockReservado: 3,
      stockDisponible: 5,
      motivo: 'Merma detectada en conteo semanal',
      usuarioId: 3,
      usuarioUsername: 'inventario.prueba',
      usuarioNombre: 'Encargado Inventario',
      fecha: '2026-12-31T18:05:00-05:00',
    };
    movimientosState.unshift(negResult);
    resolvePost(negResult);

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(await screen.findByText(/Corrección registrada \(#202\)/i)).toBeTruthy();
    const updatedZapRow = screen.getByText('Zapatos deportivos negros').closest('tr')!;
    expect(within(updatedZapRow).getByText('8')).toBeTruthy();
    expect(within(updatedZapRow).getByText('5')).toBeTruthy();

    // 6. Corrección positiva en Ventilador de mesa (10 -> 13, +3 unidades)
    const ventRow = screen.getByText('Ventilador de mesa').closest('tr')!;
    await user.click(within(ventRow).getByRole('button', { name: 'Corregir' }));
    const posDialog = await screen.findByRole('dialog', { name: 'Registrar corrección' });
    await user.type(within(posDialog).getByLabelText('Stock físico contado'), '13');
    expect(within(posDialog).getByText('+3 unidades')).toBeTruthy();
    await user.type(
      within(posDialog).getByLabelText('Motivo de la corrección'),
      'Cajas halladas en estante superior'
    );
    await user.click(within(posDialog).getByRole('button', { name: 'Revisar corrección' }));

    const posConfirm = await screen.findByRole('dialog', {
      name: 'Confirmar corrección de inventario',
    });
    expect(within(posConfirm).getByText('+3 unidades')).toBeTruthy();

    const posResult: MovimientoInventarioItem = {
      movimientoId: 203,
      varianteId: 11,
      sku: 'HOG-000001',
      productoNombre: 'Ventilador de mesa',
      categoriaNombre: 'Hogar',
      atributo: 'Estándar',
      tipoAjuste: 'AJUSTE_CORRECCION',
      cantidadAjuste: 3,
      stockAnterior: 10,
      stockNuevo: 13,
      stockReservado: 0,
      stockDisponible: 13,
      motivo: 'Cajas halladas en estante superior',
      usuarioId: 3,
      usuarioUsername: 'inventario.prueba',
      usuarioNombre: 'Encargado Inventario',
      fecha: '2026-12-31T18:06:00-05:00',
    };
    existenciasState[1] = {
      ...existenciasState[1],
      stockFisico: 13,
      stockDisponible: 13,
    };
    movimientosState.unshift(posResult);
    vi.mocked(inventarioService.registrarCorreccionInventario).mockResolvedValueOnce(posResult);

    await user.click(within(posConfirm).getByRole('button', { name: 'Confirmar corrección' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(await screen.findByText(/Corrección registrada \(#203\)/i)).toBeTruthy();

    // Revisar que ambas correcciones aparezcan en el historial
    await user.click(screen.getByRole('button', { name: 'Ver historial' }));
    expect(await screen.findByText('Cajas halladas en estante superior')).toBeTruthy();
    expect(screen.getByText('Merma detectada en conteo semanal')).toBeTruthy();
    expect(windowConfirmSpy).not.toHaveBeenCalled();
  });

  it('detecta cambio de stock en servidor antes de confirmar, maneja red ambigua sin reintento, errores API, 401 y apertura repetida sin errores de hooks', async () => {
    const user = userEvent.setup();
    renderCorreccionesApp();

    expect(await screen.findByText('Zapatos deportivos negros')).toBeTruthy();

    // 17. Apertura y cierre repetidos desde ambos puntos sin errores de hooks de React
    for (let i = 0; i < 2; i++) {
      await user.click(screen.getByRole('button', { name: '+ Registrar corrección' }));
      const d1 = await screen.findByRole('dialog', { name: 'Registrar corrección' });
      await user.click(within(d1).getByRole('button', { name: 'Cancelar' }));

      const row = screen.getByText('Zapatos deportivos negros').closest('tr')!;
      await user.click(within(row).getByRole('button', { name: 'Corregir' }));
      const d2 = await screen.findByRole('dialog', { name: 'Registrar corrección' });
      await user.click(within(d2).getByRole('button', { name: 'Cancelar' }));
    }

    // 11. Cambio de stock en servidor antes de confirmar -> recalcula diferencia y exige nueva revisión
    const zapRow = screen.getByText('Zapatos deportivos negros').closest('tr')!;
    await user.click(within(zapRow).getByRole('button', { name: 'Corregir' }));
    const dialog = await screen.findByRole('dialog', { name: 'Registrar corrección' });

    await user.type(within(dialog).getByLabelText('Stock físico contado'), '12');
    await user.type(
      within(dialog).getByLabelText('Motivo de la corrección'),
      'Revisión física de cierre'
    );

    // En servidor el stock físico pasó de 10 -> 11 antes de confirmar (diferencia recalculada +1 unidad)
    existenciasState[0] = {
      ...existenciasState[0],
      stockFisico: 11,
      stockDisponible: 8,
    };

    await user.click(within(dialog).getByRole('button', { name: 'Revisar corrección' }));
    const confirmDialog = await screen.findByRole('dialog', {
      name: 'Confirmar corrección de inventario',
    });
    expect(
      within(confirmDialog).getByText(/El stock vigente cambió en el servidor antes de confirmar/i)
    ).toBeTruthy();
    expect(within(confirmDialog).getByText('+1 unidad')).toBeTruthy();
    expect(inventarioService.registrarCorreccionInventario).not.toHaveBeenCalled();

    // Error API determinístico (400) conserva valores al volver
    vi.mocked(inventarioService.registrarCorreccionInventario).mockRejectedValueOnce(
      new ApiError(400, 'Conflicto de conteo concurrente.')
    );
    await user.click(within(confirmDialog).getByRole('button', { name: 'Confirmar corrección' }));
    expect(
      await within(confirmDialog).findByText('Conflicto de conteo concurrente.')
    ).toBeTruthy();
    await user.click(within(confirmDialog).getByRole('button', { name: 'Volver' }));
    expect(
      (within(dialog).getByLabelText('Stock físico contado') as HTMLInputElement).value
    ).toBe('12');

    // 14. Error de red ambiguo (status 0) -> no reintenta automáticamente y ofrece Revisar historial
    await user.click(within(dialog).getByRole('button', { name: 'Revisar corrección' }));
    const confirmDialog2 = await screen.findByRole('dialog', {
      name: 'Confirmar corrección de inventario',
    });
    vi.mocked(inventarioService.registrarCorreccionInventario).mockRejectedValueOnce(
      new ApiError(0, 'Conexión interrumpida')
    );
    await user.click(within(confirmDialog2).getByRole('button', { name: 'Confirmar corrección' }));
    expect(
      await within(confirmDialog2).findByText(
        /El movimiento podría haberse registrado; no reintentes automáticamente/i
      )
    ).toBeTruthy();
    expect(
      within(confirmDialog2).queryByRole('button', { name: 'Confirmar corrección' })
    ).toBeNull();
    expect(inventarioService.registrarCorreccionInventario).toHaveBeenCalledTimes(2);

    await user.click(within(confirmDialog2).getByRole('button', { name: 'Revisar historial' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await screen.findByText('Conteo físico inicial de vitrina')).toBeTruthy();

    // 401 -> redirige a /login
    await user.click(screen.getByRole('tab', { name: 'Productos' }));
    const zapRow2 = (await screen.findByText('Zapatos deportivos negros')).closest('tr')!;
    await user.click(within(zapRow2).getByRole('button', { name: 'Corregir' }));
    const d401 = await screen.findByRole('dialog', { name: 'Registrar corrección' });
    await user.type(within(d401).getByLabelText('Stock físico contado'), '15');
    await user.type(within(d401).getByLabelText('Motivo de la corrección'), 'Validación 401');
    vi.mocked(inventarioService.listarExistencias).mockRejectedValueOnce(
      new ApiError(401, 'Sesión expirada')
    );
    await user.click(within(d401).getByRole('button', { name: 'Revisar corrección' }));
    expect(await screen.findByText('Pantalla Login')).toBeTruthy();
    expect(windowConfirmSpy).not.toHaveBeenCalled();
  });
});

