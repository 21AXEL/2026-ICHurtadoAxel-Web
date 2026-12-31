import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { EmpleadosPage } from '../EmpleadosPage';
import { ApiError } from '../../services/apiClient';
import * as usuarioService from '../../services/usuarioService';
import type { UsuarioItem } from '../../types/usuario';

vi.mock('../../services/usuarioService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/usuarioService')>();
  return {
    ...actual,
    listarUsuarios: vi.fn(),
    crearEmpleado: vi.fn(),
    actualizarEmpleado: vi.fn(),
    cambiarEstadoEmpleado: vi.fn(),
    restablecerPasswordEmpleado: vi.fn(),
  };
});

function buildInitialUsuarios(): UsuarioItem[] {
  return [
    {
      id: 1,
      username: 'admin',
      nombreCompleto: 'Administrador General',
      rol: 'ADMINISTRADOR',
      activo: true,
      creadoEn: '2026-12-01T08:00:00-05:00',
    },
    {
      id: 2,
      username: 'esme',
      nombreCompleto: 'Esmeralda Paredes',
      rol: 'CAJERO',
      activo: true,
      creadoEn: '2026-12-02T09:30:00-05:00',
    },
    {
      id: 3,
      username: 'inventario.prueba',
      nombreCompleto: 'Carlos Inventario',
      rol: 'ENCARGADO_INVENTARIO',
      activo: true,
      creadoEn: '2026-12-03T10:15:00-05:00',
    },
  ];
}

function renderEmpleadosApp() {
  return render(
    <MemoryRouter initialEntries={['/admin/empleados']}>
      <Routes>
        <Route path="/admin/empleados" element={<EmpleadosPage />} />
        <Route path="/login" element={<div>Pantalla Login</div>} />
      </Routes>
    </MemoryRouter>
  );
}

describe('EmpleadosPage y modales — tabla amplia, seguridad y reglas de hooks (Fase 9D.3D.2)', () => {
  let usuariosState: UsuarioItem[];
  let windowConfirmSpy: MockInstance<(message?: string) => boolean>;

  beforeEach(() => {
    window.localStorage.clear();
    usuariosState = buildInitialUsuarios();

    vi.mocked(usuarioService.listarUsuarios).mockImplementation(async () =>
      usuariosState.map((item) => ({ ...item }))
    );

    windowConfirmSpy = vi.spyOn(window, 'confirm').mockImplementation(() => {
      throw new Error('window.confirm no debe invocarse en Gestión de empleados');
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('muestra tabla amplia sin formulario permanente, protege la cuenta admin, permite filtrar y valida creación de Cajero e Inventario', async () => {
    const user = userEvent.setup();
    renderEmpleadosApp();

    // 1. Tabla amplia visible sin formulario permanente en pantalla
    expect(await screen.findByText('Administrador General')).toBeTruthy();
    expect(screen.getByText('Esmeralda Paredes')).toBeTruthy();
    expect(screen.getByText('Carlos Inventario')).toBeTruthy();
    expect(screen.getByText('Cuentas registradas (3)')).toBeTruthy();
    expect(screen.queryByLabelText('Contraseña inicial')).toBeNull();

    // La cuenta ADMINISTRADOR muestra Cuenta protegida sin botones mutadores
    const adminRow = screen.getByText('Administrador General').closest('tr');
    expect(adminRow).not.toBeNull();
    expect(within(adminRow!).getByText('Cuenta protegida')).toBeTruthy();
    expect(within(adminRow!).queryByRole('button', { name: 'Editar' })).toBeNull();

    // Filtros por búsqueda y rol
    await user.type(screen.getByLabelText('Buscar empleado'), 'esme');
    expect(screen.getByText('Esmeralda Paredes')).toBeTruthy();
    expect(screen.queryByText('Carlos Inventario')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Limpiar' }));
    expect(screen.getByText('Carlos Inventario')).toBeTruthy();

    // 2. Abrir y cerrar «+ Nuevo empleado» sin cambios (cierre directo sin modal de descarte)
    await user.click(screen.getByRole('button', { name: '+ Nuevo empleado' }));
    const createDialog = await screen.findByRole('dialog', { name: 'Nuevo empleado' });

    // 5. Verificar que NO es posible seleccionar ADMINISTRADOR
    const rolSelect = within(createDialog).getByLabelText('Rol del empleado') as HTMLSelectElement;
    const optionValues = Array.from(rolSelect.options).map((opt) => opt.value);
    expect(optionValues).toEqual(['CAJERO', 'ENCARGADO_INVENTARIO']);
    expect(optionValues).not.toContain('ADMINISTRADOR');

    await user.click(within(createDialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Nuevo empleado' })).toBeNull();

    // 6. Validaciones de campos + modal de descarte ante cambios sin guardar
    await user.click(screen.getByRole('button', { name: '+ Nuevo empleado' }));
    const dialogValid = await screen.findByRole('dialog', { name: 'Nuevo empleado' });

    await user.type(within(dialogValid).getByLabelText('Nombre completo'), 'A');
    await user.click(within(dialogValid).getByRole('button', { name: 'Crear empleado' }));
    expect(
      await within(dialogValid).findByText(
        'El nombre completo es obligatorio (entre 2 y 120 caracteres).'
      )
    ).toBeTruthy();

    await user.clear(within(dialogValid).getByLabelText('Nombre completo'));
    await user.type(within(dialogValid).getByLabelText('Nombre completo'), 'Lucía Gómez');
    await user.type(within(dialogValid).getByLabelText('Nombre de usuario'), 'a b');
    await user.click(within(dialogValid).getByRole('button', { name: 'Crear empleado' }));
    expect(
      await within(dialogValid).findByText(/El usuario es obligatorio/i)
    ).toBeTruthy();

    await user.clear(within(dialogValid).getByLabelText('Nombre de usuario'));
    await user.type(within(dialogValid).getByLabelText('Nombre de usuario'), 'lucia.caja');
    await user.type(within(dialogValid).getByLabelText('Contraseña inicial'), '12345');
    await user.click(within(dialogValid).getByRole('button', { name: 'Crear empleado' }));
    expect(
      await within(dialogValid).findByText('La contraseña debe tener al menos 8 caracteres.')
    ).toBeTruthy();

    // Contraseña > 72 bytes UTF-8 (multibyte emojis/acentos)
    await user.clear(within(dialogValid).getByLabelText('Contraseña inicial'));
    await user.type(within(dialogValid).getByLabelText('Contraseña inicial'), 'á'.repeat(40));
    await user.click(within(dialogValid).getByRole('button', { name: 'Crear empleado' }));
    expect(
      await within(dialogValid).findByText(/La contraseña es demasiado larga/i)
    ).toBeTruthy();

    // Cancelar con cambios -> muestra ConfirmDiscardChangesModal y permite descartar sin llamar crearEmpleado
    await user.click(within(dialogValid).getByRole('button', { name: 'Cancelar' }));
    const discardAlert = await screen.findByRole('alertdialog');
    await user.click(within(discardAlert).getByRole('button', { name: 'Descartar cambios' }));
    expect(screen.queryByRole('dialog', { name: 'Nuevo empleado' })).toBeNull();
    expect(usuarioService.crearEmpleado).not.toHaveBeenCalled();

    // 3. Registrar empleado CAJERO y verificar que la contraseña nunca aparece en UI ni localStorage
    const secretCajeroPwd = 'ClaveSeguraCajero#2026';
    vi.mocked(usuarioService.crearEmpleado).mockImplementationOnce(async (payload) => {
      const created: UsuarioItem = {
        id: 4,
        username: payload.username,
        nombreCompleto: payload.nombreCompleto,
        rol: payload.rol,
        activo: true,
        creadoEn: '2026-12-31T14:00:00-05:00',
      };
      usuariosState.push(created);
      return created;
    });

    await user.click(screen.getByRole('button', { name: '+ Nuevo empleado' }));
    const dialogCajero = await screen.findByRole('dialog', { name: 'Nuevo empleado' });
    await user.type(within(dialogCajero).getByLabelText('Nombre completo'), 'Lucía Gómez');
    await user.type(within(dialogCajero).getByLabelText('Nombre de usuario'), 'lucia.caja');
    await user.type(within(dialogCajero).getByLabelText('Contraseña inicial'), secretCajeroPwd);
    await user.click(within(dialogCajero).getByRole('button', { name: 'Crear empleado' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Nuevo empleado' })).toBeNull();
    });
    expect(usuarioService.crearEmpleado).toHaveBeenCalledWith({
      nombreCompleto: 'Lucía Gómez',
      username: 'lucia.caja',
      password: secretCajeroPwd,
      rol: 'CAJERO',
    });
    expect(await screen.findByText('Lucía Gómez')).toBeTruthy();
    expect(screen.getByText('Cuentas registradas (4)')).toBeTruthy();
    expect(document.body.textContent).not.toContain(secretCajeroPwd);
    expect(JSON.stringify(window.localStorage)).not.toContain(secretCajeroPwd);

    // 4. Registrar empleado ENCARGADO_INVENTARIO
    const secretInvPwd = 'ClaveSeguraInv#2026';
    vi.mocked(usuarioService.crearEmpleado).mockImplementationOnce(async (payload) => {
      const created: UsuarioItem = {
        id: 5,
        username: payload.username,
        nombreCompleto: payload.nombreCompleto,
        rol: payload.rol,
        activo: true,
        creadoEn: '2026-12-31T14:05:00-05:00',
      };
      usuariosState.push(created);
      return created;
    });

    await user.click(screen.getByRole('button', { name: '+ Nuevo empleado' }));
    const dialogInv = await screen.findByRole('dialog', { name: 'Nuevo empleado' });
    await user.type(within(dialogInv).getByLabelText('Nombre completo'), 'Pedro Bodega');
    await user.type(within(dialogInv).getByLabelText('Nombre de usuario'), 'pedro.inv');
    await user.type(within(dialogInv).getByLabelText('Contraseña inicial'), secretInvPwd);
    await user.selectOptions(
      within(dialogInv).getByLabelText('Rol del empleado'),
      'ENCARGADO_INVENTARIO'
    );
    await user.click(within(dialogInv).getByRole('button', { name: 'Crear empleado' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Nuevo empleado' })).toBeNull();
    });
    expect(usuarioService.crearEmpleado).toHaveBeenLastCalledWith({
      nombreCompleto: 'Pedro Bodega',
      username: 'pedro.inv',
      password: secretInvPwd,
      rol: 'ENCARGADO_INVENTARIO',
    });
    expect(await screen.findByText('Pedro Bodega')).toBeTruthy();
    expect(document.body.textContent).not.toContain(secretInvPwd);
    expect(windowConfirmSpy).not.toHaveBeenCalled();
  }, 15000);

  it('permite editar nombre (con usuario y rol en solo lectura), desactivar/reactivar con confirmación explícita y restablecer contraseña sin fugas sensibles', async () => {
    const user = userEvent.setup();
    renderEmpleadosApp();

    expect(await screen.findByText('Esmeralda Paredes')).toBeTruthy();

    // 7. Editar empleado: usuario y rol solo lectura, cancelación con modal de descarte y guardado real
    const esmeRow = screen.getByText('Esmeralda Paredes').closest('tr')!;
    await user.click(within(esmeRow).getByRole('button', { name: 'Editar' }));
    const editDialog = await screen.findByRole('dialog', { name: 'Editar empleado' });
    expect(within(editDialog).getByText('esme')).toBeTruthy();
    expect(within(editDialog).getByText('Usuario (solo lectura)')).toBeTruthy();
    expect(within(editDialog).getByText('Rol asignado (solo lectura)')).toBeTruthy();
    expect(within(editDialog).queryByLabelText(/Nombre de usuario/i)).toBeNull();

    const nombreInput = within(editDialog).getByLabelText('Nombre completo');
    await user.clear(nombreInput);
    await user.type(nombreInput, 'Esmeralda Editada Temporal');

    // Cancelar con cambios abre ConfirmDiscardChangesModal (nunca window.confirm)
    await user.click(within(editDialog).getByRole('button', { name: 'Cancelar' }));
    const discardEdit = await screen.findByRole('alertdialog');
    await user.click(within(discardEdit).getByRole('button', { name: 'Descartar cambios' }));
    expect(screen.queryByRole('dialog', { name: 'Editar empleado' })).toBeNull();
    expect(usuarioService.actualizarEmpleado).not.toHaveBeenCalled();

    // Reabrir Editar y guardar nombre actualizado
    await user.click(within(esmeRow).getByRole('button', { name: 'Editar' }));
    const editDialog2 = await screen.findByRole('dialog', { name: 'Editar empleado' });
    const nombreInput2 = within(editDialog2).getByLabelText('Nombre completo');
    await user.clear(nombreInput2);
    await user.type(nombreInput2, 'Esmeralda Paredes Ruiz');

    vi.mocked(usuarioService.actualizarEmpleado).mockImplementationOnce(async (id, payload) => {
      const target = usuariosState.find((u) => u.id === id)!;
      target.nombreCompleto = payload.nombreCompleto;
      return { ...target };
    });

    await user.click(within(editDialog2).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Editar empleado' })).toBeNull();
    });
    expect(usuarioService.actualizarEmpleado).toHaveBeenCalledWith(2, {
      nombreCompleto: 'Esmeralda Paredes Ruiz',
    });
    expect(await screen.findByText('Esmeralda Paredes Ruiz')).toBeTruthy();

    // 8. Desactivar empleado (con confirmación explícita y aviso de caja ABIERTA para CAJERO)
    const updatedEsmeRow = screen.getByText('Esmeralda Paredes Ruiz').closest('tr')!;
    await user.click(within(updatedEsmeRow).getByRole('button', { name: 'Desactivar' }));
    const statusDialog = await screen.findByRole('dialog', {
      name: 'Desactivar cuenta de empleado',
    });
    expect(within(statusDialog).getByText(/Confirmación requerida:/i)).toBeTruthy();
    expect(within(statusDialog).getByText(/primero deberá cerrarla/i)).toBeTruthy();

    // Cancelar no muta estado
    await user.click(within(statusDialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog', { name: 'Desactivar cuenta de empleado' })).toBeNull();
    expect(usuarioService.cambiarEstadoEmpleado).not.toHaveBeenCalled();

    // Confirmar desactivación
    await user.click(within(updatedEsmeRow).getByRole('button', { name: 'Desactivar' }));
    const statusDialog2 = await screen.findByRole('dialog', {
      name: 'Desactivar cuenta de empleado',
    });

    vi.mocked(usuarioService.cambiarEstadoEmpleado).mockImplementationOnce(async (id, payload) => {
      const target = usuariosState.find((u) => u.id === id)!;
      target.activo = payload.activo;
      return { ...target };
    });

    await user.click(within(statusDialog2).getByRole('button', { name: 'Confirmar desactivación' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Desactivar cuenta de empleado' })).toBeNull();
    });
    expect(usuarioService.cambiarEstadoEmpleado).toHaveBeenCalledWith(2, { activo: false });

    // Reactivar empleado inactivo
    const inactiveRow = (await screen.findByText('Esmeralda Paredes Ruiz')).closest('tr')!;
    expect(within(inactiveRow).getByText('Inactivo')).toBeTruthy();
    await user.click(within(inactiveRow).getByRole('button', { name: 'Reactivar' }));
    const reactivateDialog = await screen.findByRole('dialog', {
      name: 'Reactivar cuenta de empleado',
    });

    vi.mocked(usuarioService.cambiarEstadoEmpleado).mockImplementationOnce(async (id, payload) => {
      const target = usuariosState.find((u) => u.id === id)!;
      target.activo = payload.activo;
      return { ...target };
    });

    await user.click(
      within(reactivateDialog).getByRole('button', { name: 'Confirmar reactivación' })
    );
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Reactivar cuenta de empleado' })).toBeNull();
    });
    expect(usuarioService.cambiarEstadoEmpleado).toHaveBeenLastCalledWith(2, { activo: true });

    // 9. Restablecer contraseña temporal: mostrar/ocultar, validación de coincidencia, descarte y guardado
    const activeRow = (await screen.findByText('Esmeralda Paredes Ruiz')).closest('tr')!;
    await user.click(within(activeRow).getByRole('button', { name: 'Contraseña' }));
    const resetDialog = await screen.findByRole('dialog', {
      name: 'Restablecer contraseña temporal',
    });

    const pwdInput = within(resetDialog).getByLabelText(
      'Nueva contraseña temporal'
    ) as HTMLInputElement;
    const confirmInput = within(resetDialog).getByLabelText(
      'Confirmar nueva contraseña'
    ) as HTMLInputElement;
    expect(pwdInput.type).toBe('password');
    await user.click(within(resetDialog).getByRole('button', { name: 'Mostrar contraseña' }));
    expect(pwdInput.type).toBe('text');

    await user.type(pwdInput, 'TempReset#2026');
    await user.type(confirmInput, 'Diferente#2026');
    await user.click(within(resetDialog).getByRole('button', { name: 'Guardar contraseña' }));
    expect(
      await within(resetDialog).findByText('Las contraseñas ingresadas no coinciden.')
    ).toBeTruthy();

    // Cancelar con texto escrito -> modal de descarte y sin llamar al backend
    await user.click(within(resetDialog).getByRole('button', { name: 'Cancelar' }));
    const discardReset = await screen.findByRole('alertdialog');
    await user.click(within(discardReset).getByRole('button', { name: 'Descartar cambios' }));
    expect(screen.queryByRole('dialog', { name: 'Restablecer contraseña temporal' })).toBeNull();
    expect(usuarioService.restablecerPasswordEmpleado).not.toHaveBeenCalled();

    // Reabrir y guardar restablecimiento válido
    const secretResetPwd = 'NuevaClaveSegura#99';
    await user.click(within(activeRow).getByRole('button', { name: 'Contraseña' }));
    const resetDialog2 = await screen.findByRole('dialog', {
      name: 'Restablecer contraseña temporal',
    });
    await user.type(
      within(resetDialog2).getByLabelText('Nueva contraseña temporal'),
      secretResetPwd
    );
    await user.type(
      within(resetDialog2).getByLabelText('Confirmar nueva contraseña'),
      secretResetPwd
    );

    vi.mocked(usuarioService.restablecerPasswordEmpleado).mockResolvedValueOnce({
      ...usuariosState[1],
    });

    await user.click(within(resetDialog2).getByRole('button', { name: 'Guardar contraseña' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Restablecer contraseña temporal' })).toBeNull();
    });
    expect(usuarioService.restablecerPasswordEmpleado).toHaveBeenCalledWith(2, {
      nuevaPassword: secretResetPwd,
    });
    expect(await screen.findByText(/Contraseña temporal restablecida para/i)).toBeTruthy();
    expect(document.body.textContent).not.toContain(secretResetPwd);
    expect(JSON.stringify(window.localStorage)).not.toContain(secretResetPwd);
    expect(windowConfirmSpy).not.toHaveBeenCalled();
  });

  it('maneja errores 400, 403, 409, conexión y 401 (redirección a /login), y soporta apertura repetida de modales sin errores de hooks', async () => {
    const user = userEvent.setup();
    renderEmpleadosApp();

    expect(await screen.findByText('Carlos Inventario')).toBeTruthy();

    // 13. Apertura y cierre repetidos de todos los modales en la misma sesión (sin React Error #310)
    for (let i = 0; i < 2; i++) {
      await user.click(screen.getByRole('button', { name: '+ Nuevo empleado' }));
      const cDialog = await screen.findByRole('dialog', { name: 'Nuevo empleado' });
      await user.click(within(cDialog).getByRole('button', { name: 'Cancelar' }));

      const carlosRow = screen.getByText('Carlos Inventario').closest('tr')!;
      await user.click(within(carlosRow).getByRole('button', { name: 'Editar' }));
      const eDialog = await screen.findByRole('dialog', { name: 'Editar empleado' });
      await user.click(within(eDialog).getByRole('button', { name: 'Cancelar' }));

      await user.click(within(carlosRow).getByRole('button', { name: 'Desactivar' }));
      const sDialog = await screen.findByRole('dialog', { name: 'Desactivar cuenta de empleado' });
      await user.click(within(sDialog).getByRole('button', { name: 'Cancelar' }));

      await user.click(within(carlosRow).getByRole('button', { name: 'Contraseña' }));
      const pDialog = await screen.findByRole('dialog', {
        name: 'Restablecer contraseña temporal',
      });
      await user.click(within(pDialog).getByRole('button', { name: 'Cancelar' }));
    }

    // 11. Errores 409, 400, 403 y conexión (status 0) en creación sin filtrar contraseña en alertas
    const secretErrPwd = 'ClaveErrorTest#2026';
    vi.mocked(usuarioService.crearEmpleado)
      .mockRejectedValueOnce(new ApiError(409, 'El nombre de usuario ya está registrado.'))
      .mockRejectedValueOnce(new ApiError(400, 'El rol indicado no es válido.'))
      .mockRejectedValueOnce(new ApiError(403, 'Acceso restringido al Gerente.'))
      .mockRejectedValueOnce(
        new ApiError(0, 'No fue posible conectar con el servidor. Verifica tu conexión.')
      );

    await user.click(screen.getByRole('button', { name: '+ Nuevo empleado' }));
    const errDialog = await screen.findByRole('dialog', { name: 'Nuevo empleado' });
    await user.type(within(errDialog).getByLabelText('Nombre completo'), 'Prueba Errores');
    await user.type(within(errDialog).getByLabelText('Nombre de usuario'), 'esme');
    await user.type(within(errDialog).getByLabelText('Contraseña inicial'), secretErrPwd);

    // 409
    await user.click(within(errDialog).getByRole('button', { name: 'Crear empleado' }));
    expect(
      await within(errDialog).findByText('El nombre de usuario ya está registrado.')
    ).toBeTruthy();

    // 400
    await user.click(within(errDialog).getByRole('button', { name: 'Crear empleado' }));
    expect(await within(errDialog).findByText('El rol indicado no es válido.')).toBeTruthy();

    // 403
    await user.click(within(errDialog).getByRole('button', { name: 'Crear empleado' }));
    expect(await within(errDialog).findByText('Acceso restringido al Gerente.')).toBeTruthy();

    // Error de conexión (status 0)
    await user.click(within(errDialog).getByRole('button', { name: 'Crear empleado' }));
    expect(
      await within(errDialog).findByText(
        'No fue posible conectar con el servidor. Verifica tu conexión.'
      )
    ).toBeTruthy();
    expect(within(errDialog).getByRole('alert').textContent).not.toContain(secretErrPwd);

    // 401 -> redirige a /login y limpia datos sensibles
    vi.mocked(usuarioService.crearEmpleado).mockRejectedValueOnce(
      new ApiError(401, 'No autenticado')
    );
    await user.click(within(errDialog).getByRole('button', { name: 'Crear empleado' }));
    expect(await screen.findByText('Pantalla Login')).toBeTruthy();
    expect(windowConfirmSpy).not.toHaveBeenCalled();
  });
});

