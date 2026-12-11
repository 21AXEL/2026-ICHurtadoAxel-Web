import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export function AdminSectionPage() {
  const { user } = useAuth();

  return (
    <main className="page-center">
      <section className="welcome-card compact-card">
        <span className="pill pill-admin">Gerente / Dueño</span>
        <h1>Área gerencial</h1>
        <p className="welcome-subtitle">
          Acceso concedido para <strong>{user?.nombreCompleto}</strong> ({user?.username}). Desde
          aquí puedes gestionar las cuentas de empleados y, en próximas fases, catálogo, reportes y
          metas mensuales.
        </p>
        <div className="action-row">
          <Link to="/admin/empleados" className="btn btn-primary">
            Gestionar empleados
          </Link>
          <Link to="/inicio" className="btn btn-outline">
            Volver a bienvenida
          </Link>
        </div>
      </section>
    </main>
  );
}
