import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export function AdminSectionPage() {
  const { user } = useAuth();

  return (
    <main className="page-center">
      <section className="welcome-card compact-card">
        <span className="pill pill-admin">Encargado de tienda</span>
        <h1>Área de Encargado de tienda</h1>
        <p className="welcome-subtitle">
          Acceso concedido para <strong>{user?.nombreCompleto}</strong> ({user?.username}). Desde
          esta área se gestionarán catálogo, precios, entradas de mercancía, ajustes de inventario y
          bajas por prendas dañadas.
        </p>
        <div className="action-row">
          <Link to="/inicio" className="btn btn-primary">
            Volver a bienvenida
          </Link>
        </div>
      </section>
    </main>
  );
}

