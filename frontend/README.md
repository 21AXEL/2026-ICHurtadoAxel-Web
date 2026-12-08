# Frontend (`frontend`)

Esta carpeta aloja la aplicación web cliente de **ComercialPOS** desarrollada con **React + Vite + TypeScript** y servida detrás de **Nginx** en Docker Compose.

## Almacenamiento de sesión JWT (Prototipo)

Por seguridad, el token JWT **no se guarda en `localStorage` ni en `sessionStorage`**, sino exclusivamente en memoria RAM (`apiClient.ts` / `AuthContext.tsx`). En consecuencia, al recargar la página del navegador la sesión en memoria se limpia y el sistema solicitará iniciar sesión nuevamente.
