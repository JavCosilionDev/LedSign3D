import { useProjectStore } from "../state/projectStore";

/**
 * Aviso no bloqueante para generaciones que tardan más de lo habitual. Se
 * mantiene oculto en el caso normal y desaparece al terminar la generación.
 */
export function GenerationNotice() {
  const slowGeneration = useProjectStore((s) => s.slowGeneration);
  if (!slowGeneration) return null;

  return (
    <span className="generation-notice" role="status" aria-live="polite">
      La generación puede tardar un poco más…
    </span>
  );
}
