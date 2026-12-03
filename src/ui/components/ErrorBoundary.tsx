import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps {
  readonly children: ReactNode;
}

interface ErrorBoundaryState {
  readonly error: Error | null;
}

/**
 * Aísla los errores de render del visor 3D: si Three.js falla, el resto de la
 * aplicación (carga, parámetros y exportación) sigue funcionando.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Error en el visor 3D", error, info.componentStack);
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <main className="viewer">
          <div className="viewer-overlay">
            <div className="error-box" role="alert">
              No se pudo mostrar el visor 3D. El resto de la aplicación sigue disponible.
            </div>
          </div>
        </main>
      );
    }

    return this.props.children;
  }
}
