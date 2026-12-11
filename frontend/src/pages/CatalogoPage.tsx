import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '../services/apiClient';
import {
  actualizarCategoria,
  actualizarProducto,
  actualizarVariante,
  crearCategoria,
  crearProducto,
  crearVariante,
  listarCategorias,
  listarProductos,
} from '../services/catalogoService';
import type { CategoriaItem, ProductoItem, VarianteItem } from '../types/catalogo';

type CatalogoTab = 'productos' | 'categorias';

const SKU_PATTERN = /^[a-zA-Z0-9._/-]+$/;

function formatUsd(value: number): string {
  return new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function formatCatalogError(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.status) {
      case 400:
        return err.message || 'Verifica los datos ingresados en el formulario.';
      case 401:
        return 'Tu sesión ha expirado o no es válida. Inicia sesión nuevamente.';
      case 403:
        return 'No tienes permisos de Gerente / Dueño para modificar el catálogo.';
      case 404:
        return err.message || 'El registro solicitado no existe o fue eliminado.';
      case 409:
        return err.message || 'Ya existe un registro con ese nombre o SKU.';
      default:
        return err.message || 'No se pudo completar la operación.';
    }
  }
  return 'No se pudo completar la operación. Intenta nuevamente.';
}

export function CatalogoPage() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<CatalogoTab>('productos');

  // Datos cargados desde PostgreSQL
  const [categorias, setCategorias] = useState<CategoriaItem[]>([]);
  const [productos, setProductos] = useState<ProductoItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filtros de productos
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategoriaId, setFilterCategoriaId] = useState<string>('');
  const [soloActivos, setSoloActivos] = useState(false);

  // Formulario de categorias
  const [editingCategoriaId, setEditingCategoriaId] = useState<number | null>(null);
  const [catNombre, setCatNombre] = useState('');
  const [catActiva, setCatActiva] = useState(true);
  const [isSavingCat, setIsSavingCat] = useState(false);
  const [catError, setCatError] = useState<string | null>(null);
  const [catSuccess, setCatSuccess] = useState<string | null>(null);

  // Formulario de productos
  const [editingProductoId, setEditingProductoId] = useState<number | null>(null);
  const [prodCategoriaId, setProdCategoriaId] = useState<string>('');
  const [prodNombre, setProdNombre] = useState('');
  const [prodDescripcion, setProdDescripcion] = useState('');
  const [prodActivo, setProdActivo] = useState(true);
  const [isSavingProd, setIsSavingProd] = useState(false);
  const [prodError, setProdError] = useState<string | null>(null);
  const [prodSuccess, setProdSuccess] = useState<string | null>(null);

  // Producto seleccionado y formulario de variantes
  const [selectedProductoId, setSelectedProductoId] = useState<number | null>(null);
  const [editingVarianteId, setEditingVarianteId] = useState<number | null>(null);
  const [varSku, setVarSku] = useState('');
  const [varAtributo, setVarAtributo] = useState('');
  const [varPrecioMinorista, setVarPrecioMinorista] = useState('');
  const [varPrecioMayorista, setVarPrecioMayorista] = useState('');
  const [varActivo, setVarActivo] = useState(true);
  const [isSavingVar, setIsSavingVar] = useState(false);
  const [varError, setVarError] = useState<string | null>(null);
  const [varSuccess, setVarSuccess] = useState<string | null>(null);

  const handleUnauthorized = useCallback(
    (err: unknown): boolean => {
      if (err instanceof ApiError && err.status === 401) {
        navigate('/login', { replace: true });
        return true;
      }
      return false;
    },
    [navigate]
  );

  const cargarCatalogo = useCallback(
    async (opts?: { q?: string; categoriaId?: string; activos?: boolean }) => {
      setIsLoading(true);
      setLoadError(null);
      try {
        const qVal = opts?.q ?? searchQuery;
        const catVal = opts?.categoriaId ?? filterCategoriaId;
        const activosVal = opts?.activos ?? soloActivos;

        const [cats, prods] = await Promise.all([
          listarCategorias(false),
          listarProductos({
            categoriaId: catVal ? Number(catVal) : undefined,
            soloActivos: activosVal,
            q: qVal,
          }),
        ]);
        setCategorias(cats);
        setProductos(prods);

        setSelectedProductoId((prev) => {
          if (prev && prods.some((p) => p.id === prev)) {
            return prev;
          }
          return prods.length > 0 ? prods[0].id : null;
        });
      } catch (err) {
        if (handleUnauthorized(err)) return;
        setLoadError(formatCatalogError(err));
      } finally {
        setIsLoading(false);
      }
    },
    [filterCategoriaId, handleUnauthorized, searchQuery, soloActivos]
  );

  useEffect(() => {
    void cargarCatalogo();
  }, [cargarCatalogo]);

  const categoriasActivas = useMemo(
    () => categorias.filter((c) => c.activa),
    [categorias]
  );

  const selectedProducto = useMemo(
    () => productos.find((p) => p.id === selectedProductoId) ?? null,
    [productos, selectedProductoId]
  );

  // --- Handlers Categorias ---
  const resetCategoriaForm = () => {
    setEditingCategoriaId(null);
    setCatNombre('');
    setCatActiva(true);
    setCatError(null);
  };

  const startEditCategoria = (cat: CategoriaItem) => {
    setEditingCategoriaId(cat.id);
    setCatNombre(cat.nombre);
    setCatActiva(cat.activa);
    setCatError(null);
    setCatSuccess(null);
  };

  const handleCategoriaSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSavingCat) return;
    setCatError(null);
    setCatSuccess(null);

    const nombre = catNombre.trim();
    if (nombre.length < 2 || nombre.length > 80) {
      setCatError('El nombre de la categoría debe tener entre 2 y 80 caracteres.');
      return;
    }

    setIsSavingCat(true);
    try {
      if (editingCategoriaId !== null) {
        const updated = await actualizarCategoria(editingCategoriaId, {
          nombre,
          activa: catActiva,
        });
        setCatSuccess(`Categoría "${updated.nombre}" actualizada correctamente.`);
      } else {
        const created = await crearCategoria({ nombre, activa: true });
        setCatSuccess(`Categoría "${created.nombre}" creada correctamente.`);
      }
      resetCategoriaForm();
      await cargarCatalogo();
    } catch (err) {
      if (handleUnauthorized(err)) return;
      setCatError(formatCatalogError(err));
    } finally {
      setIsSavingCat(false);
    }
  };

  // --- Handlers Productos ---
  const resetProductoForm = () => {
    setEditingProductoId(null);
    setProdCategoriaId('');
    setProdNombre('');
    setProdDescripcion('');
    setProdActivo(true);
    setProdError(null);
  };

  const startEditProducto = (prod: ProductoItem) => {
    setEditingProductoId(prod.id);
    setProdCategoriaId(String(prod.categoriaId));
    setProdNombre(prod.nombre);
    setProdDescripcion(prod.descripcion ?? '');
    setProdActivo(prod.activo);
    setProdError(null);
    setProdSuccess(null);
  };

  const handleProductoSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSavingProd) return;
    setProdError(null);
    setProdSuccess(null);

    if (!prodCategoriaId) {
      setProdError('Selecciona una categoría para el producto.');
      return;
    }
    const nombre = prodNombre.trim();
    if (nombre.length < 2 || nombre.length > 150) {
      setProdError('El nombre del producto debe tener entre 2 y 150 caracteres.');
      return;
    }

    setIsSavingProd(true);
    try {
      const payload = {
        categoriaId: Number(prodCategoriaId),
        nombre,
        descripcion: prodDescripcion.trim() ? prodDescripcion.trim() : null,
        activo: editingProductoId !== null ? prodActivo : true,
      };
      let saved: ProductoItem;
      if (editingProductoId !== null) {
        saved = await actualizarProducto(editingProductoId, payload);
        setProdSuccess(`Producto "${saved.nombre}" actualizado correctamente.`);
      } else {
        saved = await crearProducto(payload);
        setProdSuccess(
          `Producto "${saved.nombre}" creado. Ahora puedes agregarle variantes y precios.`
        );
      }
      resetProductoForm();
      setSelectedProductoId(saved.id);
      await cargarCatalogo();
    } catch (err) {
      if (handleUnauthorized(err)) return;
      setProdError(formatCatalogError(err));
    } finally {
      setIsSavingProd(false);
    }
  };

  // --- Handlers Variantes ---
  const resetVarianteForm = () => {
    setEditingVarianteId(null);
    setVarSku('');
    setVarAtributo('');
    setVarPrecioMinorista('');
    setVarPrecioMayorista('');
    setVarActivo(true);
    setVarError(null);
  };

  const startEditVariante = (variante: VarianteItem) => {
    setEditingVarianteId(variante.id);
    setVarSku(variante.sku);
    setVarAtributo(variante.atributo);
    setVarPrecioMinorista(String(variante.precioMinorista));
    setVarPrecioMayorista(String(variante.precioMayorista));
    setVarActivo(variante.activo);
    setVarError(null);
    setVarSuccess(null);
  };

  const handleSelectProducto = (prodId: number) => {
    setSelectedProductoId(prodId);
    resetVarianteForm();
    setVarSuccess(null);
  };

  const handleVarianteSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSavingVar || !selectedProducto) return;
    setVarError(null);
    setVarSuccess(null);

    const sku = varSku.trim();
    if (sku.length < 2 || sku.length > 60 || !SKU_PATTERN.test(sku)) {
      setVarError(
        'El SKU es obligatorio (2 a 60 caracteres: letras, números, punto, guion, guion bajo o barra).'
      );
      return;
    }

    const minorista = Number(varPrecioMinorista);
    const mayorista = Number(varPrecioMayorista);
    if (!Number.isFinite(minorista) || minorista <= 0) {
      setVarError('El precio minorista debe ser un monto mayor a 0.');
      return;
    }
    if (!Number.isFinite(mayorista) || mayorista <= 0) {
      setVarError('El precio mayorista debe ser un monto mayor a 0.');
      return;
    }

    const atributo = varAtributo.trim();
    if (atributo.length > 120) {
      setVarError('El atributo no puede superar 120 caracteres.');
      return;
    }

    setIsSavingVar(true);
    try {
      const payload = {
        sku,
        atributo: atributo || undefined,
        precioMinorista: Number(minorista.toFixed(2)),
        precioMayorista: Number(mayorista.toFixed(2)),
        activo: editingVarianteId !== null ? varActivo : true,
      };
      if (editingVarianteId !== null) {
        const updated = await actualizarVariante(editingVarianteId, payload);
        setVarSuccess(`Variante ${updated.sku} actualizada correctamente (stock sin cambios).`);
      } else {
        const created = await crearVariante(selectedProducto.id, payload);
        setVarSuccess(
          `Variante ${created.sku} (${created.atributo}) registrada con stock inicial en 0.`
        );
      }
      resetVarianteForm();
      await cargarCatalogo();
    } catch (err) {
      if (handleUnauthorized(err)) return;
      setVarError(formatCatalogError(err));
    } finally {
      setIsSavingVar(false);
    }
  };

  return (
    <div className="panel-page">
      <div className="page-header-row">
        <div className="page-header">
          <span className="pill pill-admin">Administración comercial</span>
          <h2>Catálogo y precios</h2>
          <p className="welcome-subtitle">
            Registra categorías, productos, variantes (talla/color, tono o Estándar) y precios
            minoristas y mayoristas. El stock se consulta aquí en modo solo lectura.
          </p>
        </div>
        <div className="tab-bar" role="tablist" aria-label="Secciones de catálogo">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'productos'}
            className={`tab-btn ${activeTab === 'productos' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('productos')}
          >
            Productos y variantes ({productos.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'categorias'}
            className={`tab-btn ${activeTab === 'categorias' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('categorias')}
          >
            Categorías ({categorias.length})
          </button>
        </div>
      </div>

      {loadError && (
        <div className="alert alert-error" role="alert">
          {loadError}
        </div>
      )}

      {activeTab === 'categorias' ? (
        <div className="empleados-grid">
          <section className="panel-card" aria-labelledby="form-categoria-titulo">
            <h2 id="form-categoria-titulo">
              {editingCategoriaId !== null ? 'Editar categoría' : 'Nueva categoría'}
            </h2>
            <p className="panel-description">
              Organiza el catálogo de la tienda por líneas de producto (ej. Calzado, Maquillaje,
              Accesorios).
            </p>

            {catError && (
              <div className="alert alert-error" role="alert">
                {catError}
              </div>
            )}
            {catSuccess && (
              <div className="alert alert-success" role="status">
                {catSuccess}
              </div>
            )}

            <form onSubmit={handleCategoriaSubmit} className="login-form" noValidate>
              <div className="field-group">
                <label htmlFor="cat-nombre">Nombre de la categoría</label>
                <input
                  id="cat-nombre"
                  type="text"
                  placeholder="Ej. Calzado deportivo"
                  value={catNombre}
                  onChange={(e) => setCatNombre(e.target.value)}
                  disabled={isSavingCat}
                  maxLength={80}
                  required
                />
              </div>

              {editingCategoriaId !== null && (
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={catActiva}
                    onChange={(e) => setCatActiva(e.target.checked)}
                    disabled={isSavingCat}
                  />
                  <span>Categoría activa</span>
                </label>
              )}

              <div className="action-row">
                <button type="submit" className="btn btn-primary" disabled={isSavingCat}>
                  {isSavingCat
                    ? 'Guardando...'
                    : editingCategoriaId !== null
                      ? 'Guardar cambios'
                      : 'Crear categoría'}
                </button>
                {editingCategoriaId !== null && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={resetCategoriaForm}
                    disabled={isSavingCat}
                  >
                    Cancelar
                  </button>
                )}
              </div>
            </form>
          </section>

          <section className="panel-card" aria-labelledby="lista-categorias-titulo">
            <div className="panel-header-row">
              <div>
                <h2 id="lista-categorias-titulo">Categorías registradas</h2>
                <p className="panel-description">
                  {categorias.length}{' '}
                  {categorias.length === 1 ? 'categoría registrada' : 'categorías registradas'}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => void cargarCatalogo()}
                disabled={isLoading}
              >
                {isLoading ? 'Actualizando...' : 'Actualizar'}
              </button>
            </div>

            {isLoading && categorias.length === 0 ? (
              <p className="empty-state">Cargando categorías...</p>
            ) : categorias.length === 0 ? (
              <p className="empty-state">
                Todavía no hay categorías registradas. Crea la primera para comenzar a cargar
                productos.
              </p>
            ) : (
              <div className="table-responsive">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Nombre</th>
                      <th>Estado</th>
                      <th>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {categorias.map((cat) => (
                      <tr key={cat.id}>
                        <td>
                          <strong>{cat.nombre}</strong>
                        </td>
                        <td>
                          <span className={`pill ${cat.activa ? 'pill-success' : 'pill-muted'}`}>
                            {cat.activa ? 'Activa' : 'Inactiva'}
                          </span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={() => startEditCategoria(cat)}
                          >
                            Editar
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      ) : (
        <>
          <div className="empleados-grid">
            <section className="panel-card" aria-labelledby="form-producto-titulo">
              <h2 id="form-producto-titulo">
                {editingProductoId !== null ? 'Editar producto' : 'Nuevo producto'}
              </h2>
              <p className="panel-description">
                Puedes registrar primero el producto y luego añadir sus variantes y precios.
              </p>

              {categoriasActivas.length === 0 && editingProductoId === null && (
                <div className="alert alert-warning" role="status">
                  Primero debes registrar al menos una categoría activa.{' '}
                  <button
                    type="button"
                    className="inline-link-btn"
                    onClick={() => setActiveTab('categorias')}
                  >
                    Ir a Categorías
                  </button>
                </div>
              )}

              {prodError && (
                <div className="alert alert-error" role="alert">
                  {prodError}
                </div>
              )}
              {prodSuccess && (
                <div className="alert alert-success" role="status">
                  {prodSuccess}
                </div>
              )}

              <form onSubmit={handleProductoSubmit} className="login-form" noValidate>
                <div className="field-group">
                  <label htmlFor="prod-categoria">Categoría</label>
                  <select
                    id="prod-categoria"
                    className="select-input"
                    value={prodCategoriaId}
                    onChange={(e) => setProdCategoriaId(e.target.value)}
                    disabled={isSavingProd}
                    required
                  >
                    <option value="">Selecciona una categoría</option>
                    {categorias.map((cat) => (
                      <option
                        key={cat.id}
                        value={cat.id}
                        disabled={!cat.activa && String(cat.id) !== prodCategoriaId}
                      >
                        {cat.nombre}
                        {!cat.activa ? ' (Inactiva)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field-group">
                  <label htmlFor="prod-nombre">Nombre del producto</label>
                  <input
                    id="prod-nombre"
                    type="text"
                    placeholder="Ej. Zapato urbano, Labial mate, Paraguas"
                    value={prodNombre}
                    onChange={(e) => setProdNombre(e.target.value)}
                    disabled={isSavingProd}
                    maxLength={150}
                    required
                  />
                </div>

                <div className="field-group">
                  <label htmlFor="prod-descripcion">Descripción (opcional)</label>
                  <textarea
                    id="prod-descripcion"
                    className="textarea-input"
                    rows={3}
                    placeholder="Detalles breves del artículo..."
                    value={prodDescripcion}
                    onChange={(e) => setProdDescripcion(e.target.value)}
                    disabled={isSavingProd}
                    maxLength={2000}
                  />
                </div>

                {editingProductoId !== null && (
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={prodActivo}
                      onChange={(e) => setProdActivo(e.target.checked)}
                      disabled={isSavingProd}
                    />
                    <span>Producto activo</span>
                  </label>
                )}

                <div className="action-row">
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={isSavingProd || (categoriasActivas.length === 0 && editingProductoId === null)}
                  >
                    {isSavingProd
                      ? 'Guardando...'
                      : editingProductoId !== null
                        ? 'Guardar cambios'
                        : 'Crear producto'}
                  </button>
                  {editingProductoId !== null && (
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={resetProductoForm}
                      disabled={isSavingProd}
                    >
                      Cancelar
                    </button>
                  )}
                </div>
              </form>
            </section>

            <section className="panel-card" aria-labelledby="lista-productos-titulo">
              <div className="panel-header-row">
                <div>
                  <h2 id="lista-productos-titulo">Productos registrados</h2>
                  <p className="panel-description">
                    Selecciona un producto para ver o registrar sus variantes y precios.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => void cargarCatalogo()}
                  disabled={isLoading}
                >
                  {isLoading ? 'Actualizando...' : 'Actualizar'}
                </button>
              </div>

              <div className="filter-bar">
                <input
                  type="search"
                  className="filter-input"
                  placeholder="Buscar por nombre o descripción..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label="Buscar productos"
                />
                <select
                  className="select-input filter-select"
                  value={filterCategoriaId}
                  onChange={(e) => setFilterCategoriaId(e.target.value)}
                  aria-label="Filtrar por categoría"
                >
                  <option value="">Todas las categorías</option>
                  {categorias.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.nombre}
                    </option>
                  ))}
                </select>
                <label className="checkbox-row filter-check">
                  <input
                    type="checkbox"
                    checked={soloActivos}
                    onChange={(e) => setSoloActivos(e.target.checked)}
                  />
                  <span>Solo activos</span>
                </label>
              </div>

              {isLoading && productos.length === 0 ? (
                <p className="empty-state">Cargando productos...</p>
              ) : productos.length === 0 ? (
                <p className="empty-state">
                  No se encontraron productos con los filtros actuales.
                </p>
              ) : (
                <div className="table-responsive">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Producto</th>
                        <th>Categoría</th>
                        <th>Variantes</th>
                        <th>Estado</th>
                        <th>Acciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {productos.map((prod) => {
                        const isSelected = prod.id === selectedProductoId;
                        return (
                          <tr key={prod.id} className={isSelected ? 'row-selected' : ''}>
                            <td>
                              <strong>{prod.nombre}</strong>
                              {prod.descripcion && (
                                <div className="cell-subtext">{prod.descripcion}</div>
                              )}
                            </td>
                            <td>
                              <span className="pill pill-muted">{prod.categoriaNombre}</span>
                            </td>
                            <td>{prod.variantes.length}</td>
                            <td>
                              <span
                                className={`pill ${prod.activo ? 'pill-success' : 'pill-muted'}`}
                              >
                                {prod.activo ? 'Activo' : 'Inactivo'}
                              </span>
                            </td>
                            <td>
                              <div className="table-actions">
                                <button
                                  type="button"
                                  className={`btn btn-sm ${isSelected ? 'btn-primary' : 'btn-outline'}`}
                                  onClick={() => handleSelectProducto(prod.id)}
                                >
                                  {isSelected ? 'Viendo variantes' : 'Variantes'}
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-outline btn-sm"
                                  onClick={() => startEditProducto(prod)}
                                >
                                  Editar
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          <section className="panel-card" aria-labelledby="variantes-titulo">
            <div className="panel-header-row">
              <div>
                <h2 id="variantes-titulo">
                  {selectedProducto
                    ? `Variantes y precios: ${selectedProducto.nombre}`
                    : 'Variantes y precios'}
                </h2>
                <p className="panel-description">
                  {selectedProducto
                    ? `Categoría: ${selectedProducto.categoriaNombre}. Las existencias se muestran solo para consulta; las entradas y ajustes se realizan en Inventario.`
                    : 'Crea o selecciona un producto arriba para gestionar sus variantes.'}
                </p>
              </div>
            </div>

            {selectedProducto && (
              <div className="empleados-grid">
                <div>
                  <h3 className="subpanel-title">
                    {editingVarianteId !== null ? 'Editar variante' : 'Agregar variante'}
                  </h3>

                  {varError && (
                    <div className="alert alert-error" role="alert">
                      {varError}
                    </div>
                  )}
                  {varSuccess && (
                    <div className="alert alert-success" role="status">
                      {varSuccess}
                    </div>
                  )}

                  <form onSubmit={handleVarianteSubmit} className="login-form" noValidate>
                    <div className="field-group">
                      <label htmlFor="var-sku">SKU único</label>
                      <input
                        id="var-sku"
                        type="text"
                        placeholder="Ej. ZAP-38-NEG o MAQ-NUDE-02"
                        value={varSku}
                        onChange={(e) => setVarSku(e.target.value)}
                        disabled={isSavingVar}
                        maxLength={60}
                        required
                      />
                    </div>

                    <div className="field-group">
                      <label htmlFor="var-atributo">Atributo (opcional para artículos simples)</label>
                      <input
                        id="var-atributo"
                        type="text"
                        placeholder="Ej. Talla 38 / Negro, Tono Nude 02..."
                        value={varAtributo}
                        onChange={(e) => setVarAtributo(e.target.value)}
                        disabled={isSavingVar}
                        maxLength={120}
                      />
                      <span className="field-hint">
                        Si lo dejas vacío, se registrará automáticamente como «Estándar».
                      </span>
                    </div>

                    <div className="price-row">
                      <div className="field-group">
                        <label htmlFor="var-minorista">Precio minorista (USD)</label>
                        <input
                          id="var-minorista"
                          type="number"
                          step="0.01"
                          min="0.01"
                          placeholder="0.00"
                          value={varPrecioMinorista}
                          onChange={(e) => setVarPrecioMinorista(e.target.value)}
                          disabled={isSavingVar}
                          required
                        />
                      </div>

                      <div className="field-group">
                        <label htmlFor="var-mayorista">Precio mayorista (USD)</label>
                        <input
                          id="var-mayorista"
                          type="number"
                          step="0.01"
                          min="0.01"
                          placeholder="0.00"
                          value={varPrecioMayorista}
                          onChange={(e) => setVarPrecioMayorista(e.target.value)}
                          disabled={isSavingVar}
                          required
                        />
                      </div>
                    </div>

                    {editingVarianteId !== null && (
                      <label className="checkbox-row">
                        <input
                          type="checkbox"
                          checked={varActivo}
                          onChange={(e) => setVarActivo(e.target.checked)}
                          disabled={isSavingVar}
                        />
                        <span>Variante activa</span>
                      </label>
                    )}

                    <div className="readonly-stock-note">
                      El stock inicial siempre inicia en <strong>0</strong> y no puede modificarse
                      desde el catálogo.
                    </div>

                    <div className="action-row">
                      <button type="submit" className="btn btn-primary" disabled={isSavingVar}>
                        {isSavingVar
                          ? 'Guardando...'
                          : editingVarianteId !== null
                            ? 'Guardar cambios'
                            : 'Agregar variante'}
                      </button>
                      {editingVarianteId !== null && (
                        <button
                          type="button"
                          className="btn btn-outline"
                          onClick={resetVarianteForm}
                          disabled={isSavingVar}
                        >
                          Cancelar
                        </button>
                      )}
                    </div>
                  </form>
                </div>

                <div>
                  <h3 className="subpanel-title">
                    Variantes registradas ({selectedProducto.variantes.length})
                  </h3>

                  {selectedProducto.variantes.length === 0 ? (
                    <p className="empty-state">
                      Este producto todavía no tiene variantes registradas. Agrega al menos una
                      variante para definir su SKU y precios.
                    </p>
                  ) : (
                    <div className="table-responsive">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>SKU</th>
                            <th>Atributo</th>
                            <th>Minorista</th>
                            <th>Mayorista</th>
                            <th>Stock físico</th>
                            <th>Reservado</th>
                            <th>Disponible</th>
                            <th>Estado</th>
                            <th>Acciones</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedProducto.variantes.map((v) => (
                            <tr key={v.id}>
                              <td>
                                <code>{v.sku}</code>
                              </td>
                              <td>
                                <strong>{v.atributo}</strong>
                              </td>
                              <td>{formatUsd(v.precioMinorista)}</td>
                              <td>{formatUsd(v.precioMayorista)}</td>
                              <td>
                                <span className="stock-readonly">{v.stockFisico}</span>
                              </td>
                              <td>
                                <span className="stock-readonly">{v.stockReservado}</span>
                              </td>
                              <td>
                                <span className="stock-readonly stock-available">
                                  {v.stockDisponible}
                                </span>
                              </td>
                              <td>
                                <span className={`pill ${v.activo ? 'pill-success' : 'pill-muted'}`}>
                                  {v.activo ? 'Activa' : 'Inactiva'}
                                </span>
                              </td>
                              <td>
                                <button
                                  type="button"
                                  className="btn btn-outline btn-sm"
                                  onClick={() => startEditVariante(v)}
                                >
                                  Editar
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

