import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ConfirmDiscardChangesModal } from '../components/ConfirmDiscardChangesModal';
import { VariantesModal } from '../components/VariantesModal';
import { useProductosLive } from '../hooks/useProductosLive';
import { ApiError } from '../services/apiClient';
import {
  actualizarCategoria,
  actualizarProducto,
  actualizarVariante,
  crearCategoria,
  crearProducto,
  crearVariante,
  listarCategorias,
} from '../services/catalogoService';
import type { CategoriaItem, ProductoItem, VariantePayload } from '../types/catalogo';
import {
  formatAutoSkuBadge,
  formatProductoVarianteCreatedMessage,
  formatVarianteCreatedMessage,
  validateVarianteFormFields,
} from '../utils/catalogoSkuFlow';
import { parseCantidadMinimaMayorista } from '../utils/checkoutFlow';
import {
  classifyProduct,
  formatPriceRange,
  formatUsd,
} from '../utils/productPresentation';
import { formatMayoristaDesde } from '../utils/quantityFormat';
import {
  EMPTY_CATEGORIA_SNAPSHOT,
  EMPTY_PRODUCTO_SNAPSHOT,
  hasCategoriaFormChanges,
  hasProductoFormChanges,
  requestGuardedExit,
  type CategoriaFormDirtyState,
  type ProductoFormDirtyState,
} from '../utils/unsavedChanges';

type CatalogoTab = 'productos' | 'categorias';

interface DiscardDialogCopy {
  title?: string;
  description?: string;
  keepEditingLabel?: string;
  discardLabel?: string;
}

function formatTime(date: Date | null): string {
  if (!date) return '—';
  return new Intl.DateTimeFormat('es-EC', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'America/Guayaquil',
  }).format(date);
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
        return err.message || 'Ya existe un registro con ese nombre o código.';
      default:
        return err.message || 'No se pudo completar la operación.';
    }
  }
  return 'No se pudo completar la operación. Intenta nuevamente.';
}

export function CatalogoPage() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<CatalogoTab>('productos');

  // Categorías cargadas desde PostgreSQL
  const [categorias, setCategorias] = useState<CategoriaItem[]>([]);
  const [isCategoriasLoading, setIsCategoriasLoading] = useState(true);
  const [categoriasError, setCategoriasError] = useState<string | null>(null);
  const catSeqRef = useRef(0);
  const catAbortRef = useRef<AbortController | null>(null);

  // Filtros de productos
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategoriaId, setFilterCategoriaId] = useState<string>('');
  const [soloActivos, setSoloActivos] = useState(false);

  // Productos y variantes con actualización automática en vivo
  const {
    productos,
    isInitialLoading: isProductsInitialLoading,
    isRefreshing: isProductsRefreshing,
    error: productosError,
    lastUpdatedAt,
    refreshNow: refreshProductos,
  } = useProductosLive({
    categoriaId: filterCategoriaId ? Number(filterCategoriaId) : undefined,
    soloActivos,
    q: searchQuery,
  });

  const loadError = productosError || categoriasError;
  const isRefreshingCatalog = isProductsRefreshing || isCategoriasLoading;

  // Modal y formulario de categorías
  const [isCategoriaModalOpen, setIsCategoriaModalOpen] = useState(false);
  const [editingCategoriaId, setEditingCategoriaId] = useState<number | null>(null);
  const [catNombre, setCatNombre] = useState('');
  const [catActiva, setCatActiva] = useState(true);
  const [catInitialSnapshot, setCatInitialSnapshot] =
    useState<CategoriaFormDirtyState>(EMPTY_CATEGORIA_SNAPSHOT);
  const [isSavingCat, setIsSavingCat] = useState(false);
  const [catError, setCatError] = useState<string | null>(null);
  const [catSuccess, setCatSuccess] = useState<string | null>(null);

  // Modal y formulario de productos (+ primera variante en creación)
  const [isProductoModalOpen, setIsProductoModalOpen] = useState(false);
  const [editingProductoId, setEditingProductoId] = useState<number | null>(null);
  const [prodCategoriaId, setProdCategoriaId] = useState<string>('');
  const [prodNombre, setProdNombre] = useState('');
  const [prodDescripcion, setProdDescripcion] = useState('');
  const [prodMinimoMayorista, setProdMinimoMayorista] = useState('');
  const [prodActivo, setProdActivo] = useState(true);

  const [firstAtributo, setFirstAtributo] = useState('');
  const [firstPrecioMinorista, setFirstPrecioMinorista] = useState('');
  const [firstPrecioMayorista, setFirstPrecioMayorista] = useState('');
  const [prodInitialSnapshot, setProdInitialSnapshot] =
    useState<ProductoFormDirtyState>(EMPTY_PRODUCTO_SNAPSHOT);

  // Protección ante guardado parcial (producto creado, primera variante fallida)
  const [pendingVariantProduct, setPendingVariantProduct] = useState<{
    id: number;
    nombre: string;
    categoriaPrefijoSku: string;
  } | null>(null);

  const [isSavingProd, setIsSavingProd] = useState(false);
  const [prodError, setProdError] = useState<string | null>(null);
  const [prodPartialNotice, setProdPartialNotice] = useState<string | null>(null);
  const [prodSuccess, setProdSuccess] = useState<string | null>(null);

  // Modal de gestión de variantes (nunca anidado con el modal de producto)
  const [modalProductoId, setModalProductoId] = useState<number | null>(null);
  const [modalOpenCreate, setModalOpenCreate] = useState(false);

  // Modal profesional de confirmación de descarte
  const [isDiscardModalOpen, setIsDiscardModalOpen] = useState(false);
  const [discardDialogCopy, setDiscardDialogCopy] = useState<DiscardDialogCopy>({});
  const pendingDiscardActionRef = useRef<(() => void) | null>(null);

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

  const cargarCategorias = useCallback(async () => {
    catAbortRef.current?.abort();
    const controller = new AbortController();
    catAbortRef.current = controller;
    const seq = ++catSeqRef.current;

    setIsCategoriasLoading(true);
    try {
      const cats = await listarCategorias(false, controller.signal);
      if (seq !== catSeqRef.current) return;
      setCategorias(cats);
      setCategoriasError(null);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (seq !== catSeqRef.current) return;
      if (handleUnauthorized(err)) return;
      setCategoriasError(formatCatalogError(err));
    } finally {
      if (seq === catSeqRef.current) {
        setIsCategoriasLoading(false);
      }
    }
  }, [handleUnauthorized]);

  useEffect(() => {
    void cargarCategorias();
    return () => {
      catAbortRef.current?.abort();
    };
  }, [cargarCategorias]);

  const cargarCatalogo = useCallback(async () => {
    await Promise.all([cargarCategorias(), refreshProductos()]);
  }, [cargarCategorias, refreshProductos]);

  const categoriasActivas = useMemo(
    () => categorias.filter((c) => c.activa),
    [categorias]
  );

  const editingCategoria = useMemo(
    () =>
      editingCategoriaId !== null
        ? categorias.find((c) => c.id === editingCategoriaId) ?? null
        : null,
    [categorias, editingCategoriaId]
  );

  const selectedCategoriaPrefijo = useMemo(() => {
    if (pendingVariantProduct) {
      return pendingVariantProduct.categoriaPrefijoSku;
    }
    if (!prodCategoriaId) return null;
    const found = categorias.find((c) => String(c.id) === prodCategoriaId);
    return found?.prefijoSku ?? null;
  }, [categorias, pendingVariantProduct, prodCategoriaId]);

  const modalProducto = useMemo(
    () => productos.find((p) => p.id === modalProductoId) ?? null,
    [productos, modalProductoId]
  );

  const editingProducto = useMemo(
    () =>
      editingProductoId !== null
        ? productos.find((p) => p.id === editingProductoId) ?? null
        : null,
    [editingProductoId, productos]
  );

  const editingKind = useMemo(
    () => (editingProducto ? classifyProduct(editingProducto.variantes) : null),
    [editingProducto]
  );

  const editingSoleVariant =
    editingProducto && editingProducto.variantes.length === 1
      ? editingProducto.variantes[0]
      : null;

  const hasUnsavedCategoriaChanges = useMemo(
    () =>
      isCategoriaModalOpen &&
      hasCategoriaFormChanges(
        {
          nombre: catNombre,
          activa: catActiva,
        },
        catInitialSnapshot
      ),
    [isCategoriaModalOpen, catNombre, catActiva, catInitialSnapshot]
  );

  const hasUnsavedProductoChanges = useMemo(
    () =>
      isProductoModalOpen &&
      hasProductoFormChanges(
        {
          categoriaId: prodCategoriaId,
          nombre: prodNombre,
          descripcion: prodDescripcion,
          minimoMayorista: prodMinimoMayorista,
          activo: prodActivo,
          firstAtributo,
          firstPrecioMinorista,
          firstPrecioMayorista,
        },
        prodInitialSnapshot
      ),
    [
      isProductoModalOpen,
      prodCategoriaId,
      prodNombre,
      prodDescripcion,
      prodMinimoMayorista,
      prodActivo,
      firstAtributo,
      firstPrecioMinorista,
      firstPrecioMayorista,
      prodInitialSnapshot,
    ]
  );

  const guardCatalogExit = useCallback(
    (
      isDirty: boolean,
      isBusy: boolean,
      action: () => void,
      copy: DiscardDialogCopy = {}
    ) => {
      requestGuardedExit({
        isDirty,
        isBusy,
        hasPendingConfirmation: isDiscardModalOpen,
        onProceed: action,
        onPromptDiscard: () => {
          pendingDiscardActionRef.current = action;
          setDiscardDialogCopy(copy);
          setIsDiscardModalOpen(true);
        },
      });
    },
    [isDiscardModalOpen]
  );

  const handleKeepEditingDiscardModal = useCallback(() => {
    pendingDiscardActionRef.current = null;
    setIsDiscardModalOpen(false);
  }, []);

  const handleConfirmDiscardModal = useCallback(() => {
    const action = pendingDiscardActionRef.current;
    pendingDiscardActionRef.current = null;
    setIsDiscardModalOpen(false);
    action?.();
  }, []);

  const closeVariantesModal = useCallback(() => {
    setModalProductoId(null);
    setModalOpenCreate(false);
  }, []);

  const openVariantesModal = useCallback((productoId: number, openCreate = false) => {
    setModalOpenCreate(openCreate);
    setModalProductoId(productoId);
  }, []);

  // --- Helpers de cierre de modales de Categoría y Producto ---
  const resetAndCloseCategoriaModal = useCallback(() => {
    setIsCategoriaModalOpen(false);
    setEditingCategoriaId(null);
    setCatNombre('');
    setCatActiva(true);
    setCatInitialSnapshot(EMPTY_CATEGORIA_SNAPSHOT);
    setCatError(null);
  }, []);

  const resetAndCloseProductoModal = useCallback(() => {
    setIsProductoModalOpen(false);
    setEditingProductoId(null);
    setPendingVariantProduct(null);
    setProdCategoriaId('');
    setProdNombre('');
    setProdDescripcion('');
    setProdMinimoMayorista('');
    setProdActivo(true);
    setFirstAtributo('');
    setFirstPrecioMinorista('');
    setFirstPrecioMayorista('');
    setProdInitialSnapshot(EMPTY_PRODUCTO_SNAPSHOT);
    setProdError(null);
    setProdPartialNotice(null);
  }, []);

  const requestCloseCategoriaModal = useCallback(() => {
    guardCatalogExit(hasUnsavedCategoriaChanges, isSavingCat, resetAndCloseCategoriaModal);
  }, [guardCatalogExit, hasUnsavedCategoriaChanges, isSavingCat, resetAndCloseCategoriaModal]);

  const requestCloseProductoModal = useCallback(() => {
    if (pendingVariantProduct !== null) {
      guardCatalogExit(true, isSavingProd, resetAndCloseProductoModal, {
        title: '¿Salir sin completar la variante?',
        description: `El producto "${pendingVariantProduct.nombre}" ya quedó guardado en el catálogo, pero todavía no tiene precio ni variante. Si sales ahora, solo se perderán los datos pendientes de la variante.`,
        keepEditingLabel: 'Seguir completando',
        discardLabel: 'Salir sin variante',
      });
      return;
    }
    guardCatalogExit(hasUnsavedProductoChanges, isSavingProd, resetAndCloseProductoModal);
  }, [
    guardCatalogExit,
    hasUnsavedProductoChanges,
    isSavingProd,
    pendingVariantProduct,
    resetAndCloseProductoModal,
  ]);

  // Cierre por Escape para los modales de Producto y Categoría (cediendo prioridad a ConfirmDiscardChangesModal)
  useEffect(() => {
    if (!isProductoModalOpen && !isCategoriaModalOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || isDiscardModalOpen) return;
      event.preventDefault();
      if (isProductoModalOpen) {
        requestCloseProductoModal();
      } else if (isCategoriaModalOpen) {
        requestCloseCategoriaModal();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [
    isProductoModalOpen,
    isCategoriaModalOpen,
    isDiscardModalOpen,
    requestCloseProductoModal,
    requestCloseCategoriaModal,
  ]);

  // --- Handlers Categorías ---
  const openCreateCategoriaModal = () => {
    setEditingCategoriaId(null);
    setCatNombre('');
    setCatActiva(true);
    setCatInitialSnapshot(EMPTY_CATEGORIA_SNAPSHOT);
    setCatError(null);
    setCatSuccess(null);
    setIsCategoriaModalOpen(true);
  };

  const openEditCategoriaModal = (cat: CategoriaItem) => {
    setEditingCategoriaId(cat.id);
    setCatNombre(cat.nombre);
    setCatActiva(cat.activa);
    setCatInitialSnapshot({ nombre: cat.nombre, activa: cat.activa });
    setCatError(null);
    setCatSuccess(null);
    setIsCategoriaModalOpen(true);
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
        setCatSuccess(
          `Categoría "${updated.nombre}" actualizada (prefijo ${updated.prefijoSku}).`
        );
      } else {
        const created = await crearCategoria({ nombre, activa: true });
        setCatSuccess(
          `Categoría "${created.nombre}" creada. Prefijo SKU: ${created.prefijoSku}.`
        );
      }
      resetAndCloseCategoriaModal();
      await cargarCatalogo();
    } catch (err) {
      if (handleUnauthorized(err)) return;
      setCatError(formatCatalogError(err));
    } finally {
      setIsSavingCat(false);
    }
  };

  // --- Handlers Productos ---
  const openCreateProductoModal = () => {
    setModalProductoId(null);
    setEditingProductoId(null);
    setPendingVariantProduct(null);
    setProdCategoriaId('');
    setProdNombre('');
    setProdDescripcion('');
    setProdMinimoMayorista('');
    setProdActivo(true);
    setFirstAtributo('');
    setFirstPrecioMinorista('');
    setFirstPrecioMayorista('');
    setProdInitialSnapshot(EMPTY_PRODUCTO_SNAPSHOT);
    setProdError(null);
    setProdPartialNotice(null);
    setProdSuccess(null);
    setIsProductoModalOpen(true);
  };

  const openEditProductoModal = (prod: ProductoItem) => {
    const kind = classifyProduct(prod.variantes);
    const simpleVar = kind === 'simple' && prod.variantes[0] ? prod.variantes[0] : null;
    const snap: ProductoFormDirtyState = {
      categoriaId: String(prod.categoriaId),
      nombre: prod.nombre,
      descripcion: prod.descripcion ?? '',
      minimoMayorista:
        prod.cantidadMinimaMayorista !== null ? String(prod.cantidadMinimaMayorista) : '',
      activo: prod.activo,
      firstAtributo: simpleVar ? simpleVar.atributo : '',
      firstPrecioMinorista: simpleVar ? String(simpleVar.precioMinorista) : '',
      firstPrecioMayorista: simpleVar ? String(simpleVar.precioMayorista) : '',
    };

    setModalProductoId(null);
    setPendingVariantProduct(null);
    setProdPartialNotice(null);
    setEditingProductoId(prod.id);
    setProdCategoriaId(snap.categoriaId);
    setProdNombre(snap.nombre);
    setProdDescripcion(snap.descripcion);
    setProdMinimoMayorista(snap.minimoMayorista);
    setProdActivo(snap.activo);
    setFirstAtributo(snap.firstAtributo);
    setFirstPrecioMinorista(snap.firstPrecioMinorista);
    setFirstPrecioMayorista(snap.firstPrecioMayorista);
    setProdInitialSnapshot(snap);
    setProdError(null);
    setProdSuccess(null);
    setIsProductoModalOpen(true);
  };

  // Transición limpia desde modal de producto hacia VariantesModal sin anidar modales
  const transitionProductoModalToVariantes = (productoId: number, openCreate = false) => {
    if (pendingVariantProduct !== null) {
      resetAndCloseProductoModal();
      openVariantesModal(productoId, openCreate);
      return;
    }
    guardCatalogExit(hasUnsavedProductoChanges, isSavingProd, () => {
      resetAndCloseProductoModal();
      openVariantesModal(productoId, openCreate);
    });
  };

  const validateFirstVariantFields = (): VariantePayload | null => {
    const result = validateVarianteFormFields(
      {
        atributo: firstAtributo,
        precioMinorista: firstPrecioMinorista,
        precioMayorista: firstPrecioMayorista,
      },
      true
    );
    if (result.error || !result.payload) {
      setProdError(result.error ?? 'Verifica los datos de precios y presentación.');
      return null;
    }
    return result.payload;
  };

  const handleProductoSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSavingProd) return;

    setProdError(null);
    setProdSuccess(null);

    // MODO 1: Edición de producto existente
    if (editingProductoId !== null) {
      if (!prodCategoriaId) {
        setProdError('Selecciona una categoría para el producto.');
        return;
      }
      const nombre = prodNombre.trim();
      if (nombre.length < 2 || nombre.length > 150) {
        setProdError('El nombre del producto debe tener entre 2 y 150 caracteres.');
        return;
      }

      const parsedMinimo = parseCantidadMinimaMayorista(prodMinimoMayorista);
      if (parsedMinimo.error) {
        setProdError(parsedMinimo.error);
        return;
      }

      const isEditingSimple = editingKind === 'simple' && editingSoleVariant !== null;
      let simpleVariantPayload: VariantePayload | null = null;

      if (isEditingSimple && editingSoleVariant) {
        const result = validateVarianteFormFields(
          {
            atributo: editingSoleVariant.atributo,
            precioMinorista: firstPrecioMinorista,
            precioMayorista: firstPrecioMayorista,
          },
          editingSoleVariant.activo
        );
        if (result.error || !result.payload) {
          setProdError(result.error ?? 'Verifica los precios ingresados.');
          return;
        }
        simpleVariantPayload = result.payload;
      }

      setIsSavingProd(true);
      let updatedProduct: ProductoItem | null = null;
      try {
        updatedProduct = await actualizarProducto(editingProductoId, {
          categoriaId: Number(prodCategoriaId),
          nombre,
          descripcion: prodDescripcion.trim() ? prodDescripcion.trim() : null,
          activo: prodActivo,
          cantidadMinimaMayorista: parsedMinimo.value,
        });
      } catch (err) {
        if (handleUnauthorized(err)) return;
        setProdError(formatCatalogError(err));
        setIsSavingProd(false);
        return;
      }

      if (isEditingSimple && editingSoleVariant && simpleVariantPayload) {
        try {
          const updatedVar = await actualizarVariante(
            editingSoleVariant.id,
            simpleVariantPayload
          );
          setProdSuccess(
            `Producto simple "${updatedProduct.nombre}" actualizado (${updatedVar.sku}).`
          );
          resetAndCloseProductoModal();
          await cargarCatalogo();
        } catch (err) {
          if (handleUnauthorized(err)) {
            setIsSavingProd(false);
            return;
          }
          setProdError(
            `Se actualizaron los datos del producto, pero no se pudieron guardar los precios: ${formatCatalogError(err)}`
          );
          await cargarCatalogo();
        } finally {
          setIsSavingProd(false);
        }
        return;
      }

      try {
        setProdSuccess(`Producto "${updatedProduct.nombre}" actualizado correctamente.`);
        resetAndCloseProductoModal();
        await cargarCatalogo();
      } finally {
        setIsSavingProd(false);
      }
      return;
    }

    // MODO 2: Reintento tras guardado parcial (producto ya creado -> SOLO registrar su primera variante)
    if (pendingVariantProduct !== null) {
      const variantData = validateFirstVariantFields();
      if (!variantData) return;

      setIsSavingProd(true);
      try {
        const createdVar = await crearVariante(pendingVariantProduct.id, variantData);
        resetAndCloseProductoModal();
        setProdSuccess(formatVarianteCreatedMessage(createdVar.sku, createdVar.atributo));
        await cargarCatalogo();
      } catch (err) {
        if (handleUnauthorized(err)) return;
        setProdError(formatCatalogError(err));
      } finally {
        setIsSavingProd(false);
      }
      return;
    }

    // MODO 3: Creación completa de producto + primera variante (SKU automático en Spring Boot)
    if (!prodCategoriaId) {
      setProdError('Selecciona una categoría para el producto.');
      return;
    }
    const nombre = prodNombre.trim();
    if (nombre.length < 2 || nombre.length > 150) {
      setProdError('El nombre del producto debe tener entre 2 y 150 caracteres.');
      return;
    }

    const parsedMinimo = parseCantidadMinimaMayorista(prodMinimoMayorista);
    if (parsedMinimo.error) {
      setProdError(parsedMinimo.error);
      return;
    }

    const variantData = validateFirstVariantFields();
    if (!variantData) return;

    setIsSavingProd(true);
    let createdProduct: ProductoItem | null = null;
    try {
      createdProduct = await crearProducto({
        categoriaId: Number(prodCategoriaId),
        nombre,
        descripcion: prodDescripcion.trim() ? prodDescripcion.trim() : null,
        activo: true,
        cantidadMinimaMayorista: parsedMinimo.value,
      });
    } catch (err) {
      if (handleUnauthorized(err)) return;
      setProdError(formatCatalogError(err));
      setIsSavingProd(false);
      return;
    }

    try {
      const createdVar = await crearVariante(createdProduct.id, variantData);
      resetAndCloseProductoModal();
      setProdSuccess(
        formatProductoVarianteCreatedMessage(createdProduct.nombre, createdVar.sku)
      );
      await cargarCatalogo();
    } catch (err) {
      if (handleUnauthorized(err)) {
        setIsSavingProd(false);
        return;
      }
      // Guardado parcial controlado: mantener modal abierto sin duplicar producto al reintentar
      setPendingVariantProduct({
        id: createdProduct.id,
        nombre: createdProduct.nombre,
        categoriaPrefijoSku: createdProduct.categoriaPrefijoSku,
      });
      setProdPartialNotice(
        `El producto "${createdProduct.nombre}" ya fue guardado en el catálogo, pero no se pudo registrar su primera variante.`
      );
      setProdError(formatCatalogError(err));
      await cargarCatalogo();
    } finally {
      setIsSavingProd(false);
    }
  };

  return (
    <div className="panel-page mc-page">
      {/* Encabezado compacto + pestañas + botón principal */}
      <div className="page-header-row mc-top-bar">
        <div className="mc-header-left">
          <div className="page-header">
            <h2>Catálogo y precios</h2>
          </div>

          <div className="tab-bar" role="tablist" aria-label="Secciones de catálogo">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'productos'}
              className={`tab-btn ${activeTab === 'productos' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('productos')}
            >
              Productos ({productos.length})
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

        <div className="live-status-bar">
          <span
            className="live-indicator"
            title="Se actualiza automáticamente cada 5 segundos mientras la pestaña está visible"
          >
            <span
              className={`live-dot ${isProductsRefreshing ? 'is-syncing' : ''}`}
              aria-hidden="true"
            />
            <span>En vivo · {formatTime(lastUpdatedAt)}</span>
          </span>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => void cargarCatalogo()}
            disabled={isRefreshingCatalog}
          >
            {isRefreshingCatalog ? 'Actualizando...' : 'Actualizar'}
          </button>
          {activeTab === 'productos' ? (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={openCreateProductoModal}
            >
              + Nuevo producto
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={openCreateCategoriaModal}
            >
              + Nueva categoría
            </button>
          )}
        </div>
      </div>

      {loadError && (
        <div className="alert alert-error" role="alert">
          {loadError}
        </div>
      )}

      {activeTab === 'productos' && prodSuccess && (
        <div className="alert alert-success mc-closed-banner" role="status">
          <span>{prodSuccess}</span>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => setProdSuccess(null)}
          >
            Ocultar
          </button>
        </div>
      )}

      {activeTab === 'categorias' && catSuccess && (
        <div className="alert alert-success mc-closed-banner" role="status">
          <span>{catSuccess}</span>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => setCatSuccess(null)}
          >
            Ocultar
          </button>
        </div>
      )}

      {activeTab === 'categorias' ? (
        <section className="panel-card avc-panel" aria-labelledby="lista-categorias-titulo">
          <div className="avc-panel-head">
            <h3 id="lista-categorias-titulo">Categorías ({categorias.length})</h3>
          </div>

          {isCategoriasLoading && categorias.length === 0 ? (
            <p className="empty-state">Cargando categorías...</p>
          ) : categorias.length === 0 ? (
            <p className="empty-state">
              Todavía no hay categorías registradas. Pulsa <strong>+ Nueva categoría</strong> para
              comenzar.
            </p>
          ) : (
            <div className="table-responsive">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Nombre</th>
                    <th>Prefijo SKU</th>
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
                        <code>{cat.prefijoSku}</code>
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
                          onClick={() => openEditCategoriaModal(cat)}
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
      ) : (
        <section className="panel-card avc-panel" aria-labelledby="lista-productos-titulo">
          <div className="avc-panel-head">
            <h3 id="lista-productos-titulo">Productos ({productos.length})</h3>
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

          {isProductsInitialLoading && productos.length === 0 ? (
            <p className="empty-state">Cargando productos...</p>
          ) : productos.length === 0 ? (
            <p className="empty-state">No se encontraron productos con los filtros actuales.</p>
          ) : (
            <div className="table-responsive">
              <table className="data-table cat-products-table">
                <thead>
                  <tr>
                    <th>Producto</th>
                    <th>Categoría</th>
                    <th>SKU / Presentaciones</th>
                    <th className="mc-align-right">Minorista</th>
                    <th className="mc-align-right">Mayorista</th>
                    <th className="mc-align-right">Existencias</th>
                    <th>Estado</th>
                    <th>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {productos.map((prod) => {
                    const kind = classifyProduct(prod.variantes);
                    const soleVar = prod.variantes.length === 1 ? prod.variantes[0] : null;
                    const totalDisponible = prod.variantes.reduce(
                      (sum, v) => sum + v.stockDisponible,
                      0
                    );
                    const previewSkus = prod.variantes.slice(0, 2);
                    const extraSkus = Math.max(0, prod.variantes.length - previewSkus.length);

                    return (
                      <tr key={prod.id}>
                        <td>
                          <strong>{prod.nombre}</strong>
                          {prod.descripcion && (
                            <div className="cell-subtext">{prod.descripcion}</div>
                          )}
                          <div className="cat-row-tags">
                            {prod.cantidadMinimaMayorista !== null ? (
                              <span className="pill pill-info">
                                {formatMayoristaDesde(prod.cantidadMinimaMayorista)}
                              </span>
                            ) : (
                              <span className="pill pill-muted">Solo minorista</span>
                            )}
                          </div>
                        </td>
                        <td className="nowrap-cell">
                          <span className="pill pill-muted">
                            {prod.categoriaNombre} · {prod.categoriaPrefijoSku}
                          </span>
                        </td>
                        <td>
                          {kind === 'sin_variantes' ? (
                            <span className="pill pill-warning">Sin precio configurado</span>
                          ) : kind === 'simple' && soleVar ? (
                            <div className="cat-sku-cell">
                              <code>{soleVar.sku}</code>
                              <span className="cell-subtext">Producto simple</span>
                            </div>
                          ) : kind === 'unica_opcion' && soleVar ? (
                            <div className="cat-sku-cell">
                              <code>{soleVar.sku}</code>
                              <span className="cell-subtext">{soleVar.atributo}</span>
                            </div>
                          ) : (
                            <div className="cat-sku-cell">
                              <span className="pill pill-info">
                                {prod.variantes.length} presentaciones
                              </span>
                              <div className="cat-sku-chips">
                                {previewSkus.map((v) => (
                                  <code key={v.id}>{v.sku}</code>
                                ))}
                                {extraSkus > 0 && (
                                  <span className="cell-subtext-inline">+{extraSkus}</span>
                                )}
                              </div>
                            </div>
                          )}
                        </td>
                        <td className="nowrap-cell mc-align-right mc-num">
                          {kind === 'sin_variantes' ? (
                            <span className="cell-subtext-inline">—</span>
                          ) : soleVar ? (
                            <strong>{formatUsd(soleVar.precioMinorista)}</strong>
                          ) : (
                            <strong>
                              {formatPriceRange(prod.variantes.map((v) => v.precioMinorista))}
                            </strong>
                          )}
                        </td>
                        <td className="nowrap-cell mc-align-right mc-num">
                          {kind === 'sin_variantes' ? (
                            <span className="cell-subtext-inline">—</span>
                          ) : soleVar ? (
                            <span>{formatUsd(soleVar.precioMayorista)}</span>
                          ) : (
                            <span>
                              {formatPriceRange(prod.variantes.map((v) => v.precioMayorista))}
                            </span>
                          )}
                        </td>
                        <td className="nowrap-cell mc-align-right">
                          {kind === 'sin_variantes' ? (
                            <span
                              className="stock-readonly stock-empty"
                              title="Sin variantes registradas"
                            >
                              —
                            </span>
                          ) : soleVar ? (
                            <span
                              className={`stock-readonly mc-num ${
                                soleVar.stockDisponible > 0 ? 'stock-available' : 'stock-empty'
                              }`}
                              title={`Físico: ${soleVar.stockFisico} · Reservado: ${soleVar.stockReservado}`}
                            >
                              {soleVar.stockDisponible}
                            </span>
                          ) : (
                            <span
                              className={`stock-readonly mc-num ${
                                totalDisponible > 0 ? 'stock-available' : 'stock-empty'
                              }`}
                              title="Existencia disponible total entre todas las presentaciones"
                            >
                              {totalDisponible}
                            </span>
                          )}
                        </td>
                        <td className="nowrap-cell">
                          <span className={`pill ${prod.activo ? 'pill-success' : 'pill-muted'}`}>
                            {prod.activo ? 'Activo' : 'Inactivo'}
                          </span>
                        </td>
                        <td className="nowrap-cell">
                          <div className="table-actions">
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => openEditProductoModal(prod)}
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() =>
                                openVariantesModal(prod.id, kind === 'sin_variantes')
                              }
                            >
                              Gestionar variantes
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
      )}

      {/* MODAL COMPACTO DE CREACIÓN / EDICIÓN DE PRODUCTO */}
      {isProductoModalOpen && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              requestCloseProductoModal();
            }
          }}
        >
          <div
            className="modal-dialog cat-form-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-producto-titulo"
          >
            <header className="modal-header mc-modal-header-compact">
              <div className="modal-title-group">
                <h2 id="modal-producto-titulo">
                  {editingProductoId !== null
                    ? 'Editar producto'
                    : pendingVariantProduct !== null
                      ? 'Completar primera variante'
                      : 'Nuevo producto'}
                </h2>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={requestCloseProductoModal}
                disabled={isSavingProd}
                aria-label="Cerrar formulario de producto"
              >
                ✕
              </button>
            </header>

            <form onSubmit={handleProductoSubmit} className="cat-modal-form" noValidate>
              <div className="modal-body mc-modal-body-compact">
                {categoriasActivas.length === 0 &&
                  editingProductoId === null &&
                  pendingVariantProduct === null && (
                    <div className="alert alert-warning" role="status">
                      Primero debes registrar al menos una categoría activa.{' '}
                      <button
                        type="button"
                        className="inline-link-btn"
                        onClick={() => {
                          resetAndCloseProductoModal();
                          setActiveTab('categorias');
                        }}
                      >
                        Ir a Categorías
                      </button>
                    </div>
                  )}

                {prodPartialNotice && pendingVariantProduct && (
                  <div className="alert alert-warning" role="status">
                    <strong>Guardado parcial:</strong> {prodPartialNotice}{' '}
                    <div className="partial-actions">
                      <button
                        type="button"
                        className="inline-link-btn"
                        onClick={() =>
                          transitionProductoModalToVariantes(pendingVariantProduct.id, true)
                        }
                      >
                        Abrir en Gestionar variantes
                      </button>
                    </div>
                  </div>
                )}

                {prodError && (
                  <div className="alert alert-error" role="alert">
                    {prodError}
                  </div>
                )}

                <div className="cat-modal-grid">
                  <div className="field-group">
                    <label htmlFor="prod-categoria">Categoría</label>
                    <select
                      id="prod-categoria"
                      className="select-input"
                      value={prodCategoriaId}
                      onChange={(e) => setProdCategoriaId(e.target.value)}
                      disabled={isSavingProd || pendingVariantProduct !== null}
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
                    <label htmlFor="prod-minimo-mayorista">Mínimo mayorista (opcional)</label>
                    <input
                      id="prod-minimo-mayorista"
                      type="text"
                      inputMode="numeric"
                      placeholder="Vacío = solo minorista (ej. 3, 6)"
                      value={prodMinimoMayorista}
                      onChange={(e) => setProdMinimoMayorista(e.target.value)}
                      disabled={isSavingProd || pendingVariantProduct !== null}
                      maxLength={6}
                      autoComplete="off"
                    />
                  </div>

                  <div className="field-group field-span-full">
                    <label htmlFor="prod-nombre">Nombre del producto</label>
                    <input
                      id="prod-nombre"
                      type="text"
                      placeholder="Ej. Ventilador de pedestal, Zapato urbano, Licuadora..."
                      value={prodNombre}
                      onChange={(e) => setProdNombre(e.target.value)}
                      disabled={isSavingProd || pendingVariantProduct !== null}
                      maxLength={150}
                      required
                    />
                  </div>

                  <div className="field-group field-span-full">
                    <label htmlFor="prod-descripcion">Descripción (opcional)</label>
                    <textarea
                      id="prod-descripcion"
                      className="textarea-input"
                      rows={2}
                      placeholder="Detalles breves del artículo..."
                      value={prodDescripcion}
                      onChange={(e) => setProdDescripcion(e.target.value)}
                      disabled={isSavingProd || pendingVariantProduct !== null}
                      maxLength={2000}
                    />
                  </div>
                </div>

                {editingProductoId !== null ? (
                  <>
                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={prodActivo}
                        onChange={(e) => setProdActivo(e.target.checked)}
                        disabled={isSavingProd}
                      />
                      <span>Producto activo</span>
                    </label>

                    {editingKind === 'simple' && editingSoleVariant && (
                      <fieldset className="form-subsection">
                        <legend>Precios y SKU (producto simple)</legend>

                        <div className="sku-readonly-row">
                          <span className="sku-readonly-label">SKU</span>
                          <code>{editingSoleVariant.sku}</code>
                          <span className="sku-readonly-hint">SKU no editable</span>
                        </div>

                        <div className="price-row">
                          <div className="field-group">
                            <label htmlFor="first-var-minorista">Precio minorista (USD)</label>
                            <input
                              id="first-var-minorista"
                              type="number"
                              step="0.01"
                              min="0.01"
                              placeholder="0.00"
                              value={firstPrecioMinorista}
                              onChange={(e) => setFirstPrecioMinorista(e.target.value)}
                              disabled={isSavingProd}
                              required
                            />
                          </div>

                          <div className="field-group">
                            <label htmlFor="first-var-mayorista">Precio mayorista (USD)</label>
                            <input
                              id="first-var-mayorista"
                              type="number"
                              step="0.01"
                              min="0.01"
                              placeholder="0.00"
                              value={firstPrecioMayorista}
                              onChange={(e) => setFirstPrecioMayorista(e.target.value)}
                              disabled={isSavingProd}
                              required
                            />
                          </div>
                        </div>

                        <div className="readonly-stock-note">
                          Existencias (solo lectura): Físico{' '}
                          <strong>{editingSoleVariant.stockFisico}</strong> · Reservado{' '}
                          <strong>{editingSoleVariant.stockReservado}</strong> · Disponible{' '}
                          <strong>{editingSoleVariant.stockDisponible}</strong>.
                        </div>
                      </fieldset>
                    )}

                    {editingKind === 'unica_opcion' && editingSoleVariant && (
                      <div className="variant-summary-card">
                        <div className="variant-summary-top">
                          <strong>Presentación: {editingSoleVariant.atributo}</strong>
                          <code>{editingSoleVariant.sku}</code>
                        </div>
                        <p className="variant-summary-meta">
                          Minorista: <strong>{formatUsd(editingSoleVariant.precioMinorista)}</strong>{' '}
                          · Mayorista:{' '}
                          <strong>{formatUsd(editingSoleVariant.precioMayorista)}</strong> ·
                          Disponible: <strong>{editingSoleVariant.stockDisponible}</strong>
                        </p>
                        <button
                          type="button"
                          className="inline-link-btn"
                          onClick={() =>
                            transitionProductoModalToVariantes(editingProductoId, false)
                          }
                        >
                          Gestionar variantes y precios
                        </button>
                      </div>
                    )}

                    {editingKind === 'multiple' && editingProducto && (
                      <div className="variant-summary-card">
                        <p className="variant-summary-meta">
                          Este producto tiene{' '}
                          <strong>{editingProducto.variantes.length} presentaciones</strong>.
                          Administra sus precios de forma individual desde variantes.
                        </p>
                        <button
                          type="button"
                          className="inline-link-btn"
                          onClick={() =>
                            transitionProductoModalToVariantes(editingProductoId, false)
                          }
                        >
                          Gestionar variantes y precios
                        </button>
                      </div>
                    )}

                    {editingKind === 'sin_variantes' && (
                      <div className="alert alert-warning" role="status">
                        <strong>Sin precio configurado.</strong>{' '}
                        <button
                          type="button"
                          className="inline-link-btn"
                          onClick={() =>
                            transitionProductoModalToVariantes(editingProductoId, true)
                          }
                        >
                          Agregar primera variante
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <fieldset className="form-subsection">
                    <legend>Precio y presentación inicial</legend>

                    <div className="sku-readonly-row" aria-live="polite">
                      <span className="pill pill-info">
                        {formatAutoSkuBadge(selectedCategoriaPrefijo)}
                      </span>
                    </div>

                    <div className="field-group">
                      <label htmlFor="first-var-atributo">
                        Opción / presentación (opcional para producto simple)
                      </label>
                      <input
                        id="first-var-atributo"
                        type="text"
                        placeholder="Vacío = Estándar · Ej. Negro / Talla 39, 500 ml..."
                        value={firstAtributo}
                        onChange={(e) => setFirstAtributo(e.target.value)}
                        disabled={isSavingProd}
                        maxLength={120}
                      />
                    </div>

                    <div className="price-row">
                      <div className="field-group">
                        <label htmlFor="first-var-minorista">Precio minorista (USD)</label>
                        <input
                          id="first-var-minorista"
                          type="number"
                          step="0.01"
                          min="0.01"
                          placeholder="0.00"
                          value={firstPrecioMinorista}
                          onChange={(e) => setFirstPrecioMinorista(e.target.value)}
                          disabled={isSavingProd}
                          required
                        />
                      </div>

                      <div className="field-group">
                        <label htmlFor="first-var-mayorista">Precio mayorista (USD)</label>
                        <input
                          id="first-var-mayorista"
                          type="number"
                          step="0.01"
                          min="0.01"
                          placeholder="0.00"
                          value={firstPrecioMayorista}
                          onChange={(e) => setFirstPrecioMayorista(e.target.value)}
                          disabled={isSavingProd}
                          required
                        />
                      </div>
                    </div>

                    <div className="readonly-stock-note">
                      Stock inicial: <strong>0</strong> (se gestiona en Inventario).
                    </div>
                  </fieldset>
                )}
              </div>

              <footer className="cat-modal-footer">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={requestCloseProductoModal}
                  disabled={isSavingProd}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={
                    isSavingProd ||
                    (categoriasActivas.length === 0 &&
                      editingProductoId === null &&
                      pendingVariantProduct === null)
                  }
                >
                  {isSavingProd ? (
                    <>
                      <span className="spinner" aria-hidden="true" />
                      <span>Guardando...</span>
                    </>
                  ) : editingProductoId !== null ? (
                    'Guardar'
                  ) : pendingVariantProduct !== null ? (
                    'Guardar variante'
                  ) : (
                    'Guardar producto'
                  )}
                </button>
              </footer>
            </form>
          </div>
        </div>
      )}

      {/* MODAL COMPACTO DE CREACIÓN / EDICIÓN DE CATEGORÍA */}
      {isCategoriaModalOpen && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              requestCloseCategoriaModal();
            }
          }}
        >
          <div
            className="modal-dialog cat-category-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-categoria-titulo"
          >
            <header className="modal-header mc-modal-header-compact">
              <div className="modal-title-group">
                <h2 id="modal-categoria-titulo">
                  {editingCategoriaId !== null ? 'Editar categoría' : 'Nueva categoría'}
                </h2>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={requestCloseCategoriaModal}
                disabled={isSavingCat}
                aria-label="Cerrar formulario de categoría"
              >
                ✕
              </button>
            </header>

            <form onSubmit={handleCategoriaSubmit} className="cat-modal-form" noValidate>
              <div className="modal-body mc-modal-body-compact">
                {catError && (
                  <div className="alert alert-error" role="alert">
                    {catError}
                  </div>
                )}

                <div className="field-group">
                  <label htmlFor="cat-nombre">Nombre de la categoría</label>
                  <input
                    id="cat-nombre"
                    type="text"
                    placeholder="Ej. Electrodomésticos, Calzado, Hogar"
                    value={catNombre}
                    onChange={(e) => setCatNombre(e.target.value)}
                    disabled={isSavingCat}
                    maxLength={80}
                    required
                  />
                </div>

                {editingCategoria ? (
                  <div className="sku-readonly-row">
                    <span className="sku-readonly-label">Prefijo SKU</span>
                    <code>{editingCategoria.prefijoSku}</code>
                    <span className="sku-readonly-hint">No editable</span>
                  </div>
                ) : (
                  <div className="sku-readonly-row">
                    <span className="pill pill-info">Prefijo SKU automático</span>
                  </div>
                )}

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
              </div>

              <footer className="cat-modal-footer">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={requestCloseCategoriaModal}
                  disabled={isSavingCat}
                >
                  Cancelar
                </button>
                <button type="submit" className="btn btn-primary" disabled={isSavingCat}>
                  {isSavingCat
                    ? 'Guardando...'
                    : editingCategoriaId !== null
                      ? 'Guardar'
                      : 'Guardar categoría'}
                </button>
              </footer>
            </form>
          </div>
        </div>
      )}

      <VariantesModal
        producto={modalProducto}
        openCreateOnOpen={modalOpenCreate}
        onClose={closeVariantesModal}
        onVarianteSaved={async () => {
          await cargarCatalogo();
        }}
      />

      <ConfirmDiscardChangesModal
        isOpen={isDiscardModalOpen}
        title={discardDialogCopy.title}
        description={discardDialogCopy.description}
        keepEditingLabel={discardDialogCopy.keepEditingLabel}
        discardLabel={discardDialogCopy.discardLabel}
        onKeepEditing={handleKeepEditingDiscardModal}
        onConfirmDiscard={handleConfirmDiscardModal}
      />
    </div>
  );
}
