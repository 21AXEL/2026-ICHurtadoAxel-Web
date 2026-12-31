import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { EntradasInventarioPage } from '../EntradasInventarioPage';
import { ApiError } from '../../services/apiClient';
import * as inventarioService from '../../services/inventarioService';
import type {
  EntradaInventarioResult,
  ExistenciaVarianteItem,
  MovimientoInventarioItem,
} from '../../types/inventario';

vi.mock('../../services/inventarioService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/inventarioService')>();
  return {
    ...actual,
    listarExistencias: vi.fn(),
    listarMovimientosInventario: vi.fn(),
    registrarEntradaInventario: vi.fn(),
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
      stockFisico: 17,
      stockReservado: 2,
      stockDisponible: 15,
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
      stockFisico: 4,
      stockReservado: 0,
      stockDisponible: 4,
      varianteActiva: true,
      productoActivo: true,
    },
  ];
}

function buildInitialMovimientos(): MovimientoInventarioItem[] {
  return [
    {
      movimientoId: 101,
      varianteId: 10,
      sku: 'ZAP-NEG-39',
      productoNombre: 'Zapatos deportivos negros',
      categoriaNombre: 'Calzado',
      atributo: 'Negro / Talla 39',
      tipoAjuste: 'ENTRADA',
      cantidadAjuste: 20,
      stockAnterior: 0,
      stockNuevo: 20,
      stockReservado: 2,
      stockDisponible: 18,
      motivo: 'Reposición inicial bodega',
      usuarioId: 3,
      usuarioUsername: 'inventario.prueba',
      usuarioNombre: 'Encargado Inventario',
      fecha: '2026-12-28T10:00:00-05:00',
    },
  ];
}

function renderEntradasApp() {
  return render(
    <MemoryRouter initialEntries={['/inventario/entradas']}>
      <Routes>
        <Route path="/inventario/entradas" element={<EntradasInventarioPage />} />
        <Route path="/inventario/existencias" element={<div>Pantalla Existencias</div>} />
        <Route path="/login" element={<div>Pantalla Login</div>} />
      </Routes>
    </MemoryRouter>
  );
}

describe('EntradasInventarioPage + RegistrarEntradaModal — diseño compacto y seguridad (Fase 9D.3E.1)', () => {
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
      throw new Error('window.confirm no debe invocarse en Entradas de mercancía');
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renderiza sin formulario lateral, cambia entre Productos e Historial, filtra y abre el modal desde el botón principal y desde una fila', async () => {
    const user = userEvent.setup();
    renderEntradasApp();

    // 1. Renderizado sin formulario lateral permanente
    expect(await screen.findByText('Zapatos deportivos negros')).toBeTruthy();
    expect(screen.getByText('Ventilador de mesa')).toBeTruthy();
    expect(screen.queryByLabelText('Cantidad que ingresa')).toBeNull();

    // 3. Búsqueda y filtro por categoría
    await user.type(screen.getByLabelText('Buscar variantes activas'), 'HOG-000001');
    expect(screen.queryByText('Zapatos deportivos negros')).toBeNull();
    expect(screen.getByText('Ventilador de mesa')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Limpiar' }));
    expect(screen.getByText('Zapatos deportivos negros')).toBeTruthy();

    await user.selectOptions(screen.getByLabelText('Filtrar por categoría'), '1');
    expect(screen.queryByText('Ventilador de mesa')).toBeNull();
    await user.selectOptions(screen.getByLabelText('Filtrar por categoría'), '');
    expect(screen.getByText('Ventilador de mesa')).toBeTruthy();

    // 2. Cambio entre pestañas Productos e Historial de entradas
    await user.click(screen.getByRole('tab', { name: 'Historial de entradas' }));
    expect(await screen.findByText('Reposición inicial bodega')).toBeTruthy();
    expect(screen.getByText('Encargado Inventario')).toBeTruthy();

    await user.click(screen.getByRole('tab', { name: 'Productos' }));
    expect(await screen.findByText('Zapatos deportivos negros')).toBeTruthy();

    // 4. Apertura desde «+ Registrar entrada» (con buscador y selector dentro del modal)
    await user.click(screen.getByRole('button', { name: '+ Registrar entrada' }));
    const generalDialog = await screen.findByRole('dialog', { name: 'Registrar entrada' });
    const modalSearchInput = within(generalDialog).getByLabelText('Buscar variante');
    expect(modalSearchInput).toBeTruthy();
    expect(modalSearchInput.classList.contains('inv-modal-search-input')).toBe(true);

    // Verifica que el contenedor del buscador no usa flex-basis vertical artificial y que el SVG tiene dimensiones explícitas
    const modalSearchWrap = modalSearchInput.parentElement as HTMLElement;
    expect(modalSearchWrap.classList.contains('inv-modal-search-wrap')).toBe(true);
    expect(modalSearchWrap.classList.contains('emp-search-wrap')).toBe(false);
    expect(modalSearchWrap.style.height).toBe('');
    const modalSearchSvg = modalSearchWrap.querySelector('svg');
    expect(modalSearchSvg).not.toBeNull();
    expect(modalSearchSvg?.getAttribute('width')).toBe('16');
    expect(modalSearchSvg?.getAttribute('height')).toBe('16');
    expect(modalSearchSvg?.classList.contains('inv-modal-search-icon')).toBe(true);

    expect(within(generalDialog).getByLabelText('Producto / variante')).toBeTruthy();
    await user.selectOptions(within(generalDialog).getByLabelText('Producto / variante'), '11');
    expect(within(generalDialog).getByText('HOG-000001')).toBeTruthy();

    // 9. Cancelación con cambios sin guardar -> ConfirmDiscardChangesModal (nunca window.confirm)
    await user.type(within(generalDialog).getByLabelText('Cantidad que ingresa'), '5');
    await user.click(within(generalDialog).getByRole('button', { name: 'Cancelar' }));
    const discardAlert = await screen.findByRole('alertdialog');
    await user.click(within(discardAlert).getByRole('button', { name: 'Seguir editando' }));
    expect(
      (within(generalDialog).getByLabelText('Cantidad que ingresa') as HTMLInputElement).value
    ).toBe('5');

    await user.click(within(generalDialog).getByRole('button', { name: 'Cancelar' }));
    const discardAlert2 = await screen.findByRole('alertdialog');
    await user.click(within(discardAlert2).getByRole('button', { name: 'Descartar cambios' }));
    expect(screen.queryByRole('dialog', { name: 'Registrar entrada' })).toBeNull();
    expect(inventarioService.registrarEntradaInventario).not.toHaveBeenCalled();

    // 5. Apertura desde una variante concreta de la tabla (pre-seleccionada, sin selector redundante)
    const zapatoRow = screen.getByText('Zapatos deportivos negros').closest('tr')!;
    await user.click(within(zapatoRow).getByRole('button', { name: 'Registrar entrada' }));
    const rowDialog = await screen.findByRole('dialog', { name: 'Registrar entrada' });
    expect(within(rowDialog).getByText('ZAP-NEG-39')).toBeTruthy();
    expect(within(rowDialog).queryByLabelText('Producto / variante')).toBeNull();
    await user.click(within(rowDialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog', { name: 'Registrar entrada' })).toBeNull();
    expect(windowConfirmSpy).not.toHaveBeenCalled();
  });

  it('valida cantidad, verifica stock vigente en servidor antes de confirmar, avisa si el stock cambió, bloquea doble envío y actualiza existencias e historial', async () => {
    const user = userEvent.setup();
    renderEntradasApp();

    const zapatoRow = (await screen.findByText('Zapatos deportivos negros')).closest('tr')!;
    await user.click(within(zapatoRow).getByRole('button', { name: 'Registrar entrada' }));
    const dialog = await screen.findByRole('dialog', { name: 'Registrar entrada' });

    // 6. Validaciones de cantidad (vacía, 0, negativa, decimal)
    await user.click(within(dialog).getByRole('button', { name: 'Registrar entrada' }));
    expect(
      await within(dialog).findByText('Ingresa una cantidad entera mayor a 0.')
    ).toBeTruthy();

    await user.type(within(dialog).getByLabelText('Cantidad que ingresa'), '0');
    await user.click(within(dialog).getByRole('button', { name: 'Registrar entrada' }));
    expect(
      await within(dialog).findByText('Ingresa una cantidad entera mayor a 0.')
    ).toBeTruthy();

    await user.clear(within(dialog).getByLabelText('Cantidad que ingresa'));
    await user.type(within(dialog).getByLabelText('Cantidad que ingresa'), '2.5');
    await user.click(within(dialog).getByRole('button', { name: 'Registrar entrada' }));
    expect(
      await within(dialog).findByText('Ingresa una cantidad entera mayor a 0.')
    ).toBeTruthy();

    // 7. Stock cambia en el servidor antes de confirmar -> avisa sin afirmar que ya se registró
    await user.clear(within(dialog).getByLabelText('Cantidad que ingresa'));
    await user.type(within(dialog).getByLabelText('Cantidad que ingresa'), '6');
    await user.type(
      within(dialog).getByLabelText('Observación (opcional)'),
      'Compra proveedor factura #88'
    );

    // Simulamos que otro usuario modificó el stock físico de 17 -> 19 en el servidor
    existenciasState[0] = {
      ...existenciasState[0],
      stockFisico: 19,
      stockDisponible: 17,
    };

    await user.click(within(dialog).getByRole('button', { name: 'Registrar entrada' }));
    const confirmDialog = await screen.findByRole('dialog', {
      name: 'Confirmar entrada de mercancía',
    });
    expect(
      within(confirmDialog).getByText(/El stock vigente cambió en el servidor antes de confirmar/i)
    ).toBeTruthy();
    expect(within(confirmDialog).getByText(/La entrada todavía NO se ha registrado/i)).toBeTruthy();
    expect(within(confirmDialog).getByText('19 → 25')).toBeTruthy();
    expect(inventarioService.registrarEntradaInventario).not.toHaveBeenCalled();

    // 8 & 10. Bloqueo contra doble envío + respuesta exitosa y actualización visual
    let resolvePost!: (value: EntradaInventarioResult) => void;
    const pendingPost = new Promise<EntradaInventarioResult>((resolve) => {
      resolvePost = resolve;
    });
    vi.mocked(inventarioService.registrarEntradaInventario).mockReturnValueOnce(pendingPost);

    const confirmBtn = within(confirmDialog).getByRole('button', { name: 'Confirmar entrada' });
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);
    expect(inventarioService.registrarEntradaInventario).toHaveBeenCalledTimes(1);
    expect(inventarioService.registrarEntradaInventario).toHaveBeenCalledWith({
      varianteId: 10,
      cantidad: 6,
      observacion: 'Compra proveedor factura #88',
    });

    // Actualizamos estado simulado en servidor antes de resolver
    existenciasState[0] = {
      ...existenciasState[0],
      stockFisico: 25,
      stockDisponible: 23,
    };
    movimientosState.unshift({
      movimientoId: 102,
      varianteId: 10,
      sku: 'ZAP-NEG-39',
      productoNombre: 'Zapatos deportivos negros',
      categoriaNombre: 'Calzado',
      atributo: 'Negro / Talla 39',
      tipoAjuste: 'ENTRADA',
      cantidadAjuste: 6,
      stockAnterior: 19,
      stockNuevo: 25,
      stockReservado: 2,
      stockDisponible: 23,
      motivo: 'Compra proveedor factura #88',
      usuarioId: 3,
      usuarioUsername: 'inventario.prueba',
      usuarioNombre: 'Encargado Inventario',
      fecha: '2026-12-31T17:45:00-05:00',
    });

    resolvePost({
      movimientoId: 102,
      varianteId: 10,
      sku: 'ZAP-NEG-39',
      productoNombre: 'Zapatos deportivos negros',
      atributo: 'Negro / Talla 39',
      tipoAjuste: 'ENTRADA',
      cantidad: 6,
      stockAnterior: 19,
      stockNuevo: 25,
      stockReservado: 2,
      stockDisponible: 23,
      observacion: 'Compra proveedor factura #88',
      usuarioId: 3,
      usuarioUsername: 'inventario.prueba',
      usuarioNombre: 'Encargado Inventario',
      fecha: '2026-12-31T17:45:00-05:00',
    });

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    expect(await screen.findByText(/Entrada registrada \(#102\)/i)).toBeTruthy();
    const updatedRow = screen.getByText('Zapatos deportivos negros').closest('tr')!;
    expect(within(updatedRow).getByText('25')).toBeTruthy();
    expect(within(updatedRow).getByText('23')).toBeTruthy();

    // Ir a historial desde el botón del banner y confirmar que aparece el nuevo movimiento
    await user.click(screen.getByRole('button', { name: 'Ver historial' }));
    expect(await screen.findByText('Compra proveedor factura #88')).toBeTruthy();
    expect(windowConfirmSpy).not.toHaveBeenCalled();
  });

  it('maneja error API conservando datos, bloquea reintento automático en red ambigua, redirige en 401 y soporta apertura repetida sin errores de hooks', async () => {
    const user = userEvent.setup();
    renderEntradasApp();

    expect(await screen.findByText('Ventilador de mesa')).toBeTruthy();

    // 12. Apertura y cierre repetidos desde ambos accesos sin errores de hooks de React
    for (let i = 0; i < 2; i++) {
      await user.click(screen.getByRole('button', { name: '+ Registrar entrada' }));
      const d1 = await screen.findByRole('dialog', { name: 'Registrar entrada' });
      await user.click(within(d1).getByRole('button', { name: 'Cancelar' }));

      const ventRow = screen.getByText('Ventilador de mesa').closest('tr')!;
      await user.click(within(ventRow).getByRole('button', { name: 'Registrar entrada' }));
      const d2 = await screen.findByRole('dialog', { name: 'Registrar entrada' });
      await user.click(within(d2).getByRole('button', { name: 'Cancelar' }));
    }

    // 11a. Error API determinístico (400): muestra mensaje y conserva datos al volver al formulario
    const ventRow = screen.getByText('Ventilador de mesa').closest('tr')!;
    await user.click(within(ventRow).getByRole('button', { name: 'Registrar entrada' }));
    const dialog = await screen.findByRole('dialog', { name: 'Registrar entrada' });

    await user.type(within(dialog).getByLabelText('Cantidad que ingresa'), '3');
    await user.type(within(dialog).getByLabelText('Observación (opcional)'), 'Lote ventiladores');
    await user.click(within(dialog).getByRole('button', { name: 'Registrar entrada' }));

    const confirmDialog = await screen.findByRole('dialog', {
      name: 'Confirmar entrada de mercancía',
    });

    vi.mocked(inventarioService.registrarEntradaInventario).mockRejectedValueOnce(
      new ApiError(400, 'La variante no admite entradas en este momento.')
    );
    await user.click(within(confirmDialog).getByRole('button', { name: 'Confirmar entrada' }));
    expect(
      await within(confirmDialog).findByText('La variante no admite entradas en este momento.')
    ).toBeTruthy();

    // Volver al formulario preserva cantidad y observación
    await user.click(within(confirmDialog).getByRole('button', { name: 'Volver' }));
    expect(
      (within(dialog).getByLabelText('Cantidad que ingresa') as HTMLInputElement).value
    ).toBe('3');
    expect(
      (within(dialog).getByLabelText('Observación (opcional)') as HTMLTextAreaElement).value
    ).toBe('Lote ventiladores');

    // 11b. Respuesta de red ambigua (status 0): NO reintenta automáticamente y bloquea reenvío ciego
    await user.click(within(dialog).getByRole('button', { name: 'Registrar entrada' }));
    const confirmDialog2 = await screen.findByRole('dialog', {
      name: 'Confirmar entrada de mercancía',
    });
    vi.mocked(inventarioService.registrarEntradaInventario).mockRejectedValueOnce(
      new ApiError(0, 'Error de red')
    );
    await user.click(within(confirmDialog2).getByRole('button', { name: 'Confirmar entrada' }));

    expect(
      await within(confirmDialog2).findByText(/Para evitar duplicar mercancía, no reintentes/i)
    ).toBeTruthy();
    expect(within(confirmDialog2).queryByRole('button', { name: 'Confirmar entrada' })).toBeNull();
    expect(inventarioService.registrarEntradaInventario).toHaveBeenCalledTimes(2);

    // Botón Revisar historial cierra el modal y lleva a la pestaña Historial
    await user.click(within(confirmDialog2).getByRole('button', { name: 'Revisar historial' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await screen.findByText('Reposición inicial bodega')).toBeTruthy();

    // 11c. 401 -> redirige a /login
    await user.click(screen.getByRole('tab', { name: 'Productos' }));
    const ventRow2 = (await screen.findByText('Ventilador de mesa')).closest('tr')!;
    await user.click(within(ventRow2).getByRole('button', { name: 'Registrar entrada' }));
    const d401 = await screen.findByRole('dialog', { name: 'Registrar entrada' });
    await user.type(within(d401).getByLabelText('Cantidad que ingresa'), '2');
    vi.mocked(inventarioService.listarExistencias).mockRejectedValueOnce(
      new ApiError(401, 'Sesión expirada')
    );
    await user.click(within(d401).getByRole('button', { name: 'Registrar entrada' }));
    expect(await screen.findByText('Pantalla Login')).toBeTruthy();
    expect(windowConfirmSpy).not.toHaveBeenCalled();
  });
});

