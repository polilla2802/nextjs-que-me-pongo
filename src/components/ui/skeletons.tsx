/** Esqueleto de una vista de detalle: foto a la izquierda y ficha a la derecha. */
export function DetailSkeleton() {
  return (
    <div aria-busy="true" aria-label="Cargando" className="grid gap-6 md:grid-cols-2 md:gap-10">
      <div className="skeleton aspect-3/4 w-full" />
      <div className="flex flex-col gap-3">
        <div className="skeleton h-4 w-32" />
        <div className="skeleton h-8 w-3/4" />
        <div className="skeleton h-10 w-full" />
        <div className="skeleton h-32 w-full" />
      </div>
    </div>
  );
}

/** Esqueleto de página con cuadrícula de tarjetas 3:4, como la tienda cargando. */
export function PageSkeleton() {
  return (
    <div aria-busy="true" aria-label="Cargando" className="flex flex-col gap-6 py-2">
      <div className="skeleton h-4 w-48" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-5">
        {Array.from({ length: 8 }, (_, index) => (
          <div key={index} className="flex flex-col gap-2">
            <div className="skeleton aspect-3/4 w-full" />
            <div className="skeleton h-3 w-3/4" />
            <div className="skeleton h-3 w-1/2" />
          </div>
        ))}
      </div>
    </div>
  );
}
