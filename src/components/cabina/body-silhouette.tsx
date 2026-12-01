import { BUILD_LABELS, type BodyShape, type Build } from "@/lib/schemas/enums";
import type { ProfileDraft } from "@/lib/schemas/profile";

/** Ancho relativo por complexión (cuando no hay estatura y peso para calcularlo). */
const BUILD_WIDTH: Record<Build, number> = { delgada: 0.88, media: 1, atletica: 1.04, robusta: 1.18 };

/** Proporción hombros / cintura / cadera por forma de cuerpo. */
const SHAPE: Record<BodyShape, { shoulders: number; waist: number; hips: number }> = {
  rectangulo: { shoulders: 1, waist: 1, hips: 1 },
  triangulo: { shoulders: 0.93, waist: 1, hips: 1.14 },
  pera: { shoulders: 0.92, waist: 1, hips: 1.16 },
  triangulo_invertido: { shoulders: 1.14, waist: 0.96, hips: 0.94 },
  trapecio: { shoulders: 1.08, waist: 0.94, hips: 1 },
  reloj_de_arena: { shoulders: 1.04, waist: 0.82, hips: 1.06 },
  ovalo: { shoulders: 1, waist: 1.22, hips: 1.05 },
  manzana: { shoulders: 1.02, waist: 1.18, hips: 1 },
};

const CENTER = 60;
const GROUND = 256;
const HEAD_TOP = 6;
/** Estatura que llena la pantalla; las demás se dibujan a escala (nunca se salen por arriba). */
const FULL_HEIGHT_CM = 195;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Medidas de la silueta (unidades del viewBox) a partir del perfil. */
export function silhouetteMetrics(profile: Pick<ProfileDraft, "heightCm" | "weightKg" | "build" | "bodyShape">) {
  const bmi = profile.heightCm && profile.weightKg ? profile.weightKg / (profile.heightCm / 100) ** 2 : null;
  const width = bmi ? clamp(0.8 + (bmi - 20) * 0.025, 0.82, 1.35) : profile.build ? BUILD_WIDTH[profile.build] : 1;
  const shape = SHAPE[profile.bodyShape ?? "rectangulo"];
  return {
    scale: profile.heightCm ? clamp(profile.heightCm / FULL_HEIGHT_CM, 0.78, 1) : 0.9,
    shoulders: 24 * width * shape.shoulders,
    chest: 21 * width * ((shape.shoulders + shape.waist) / 2),
    waist: 16 * width * shape.waist,
    hips: 20 * width * shape.hips,
  };
}

type Metrics = ReturnType<typeof silhouetteMetrics>;

/** Interpolación lineal por tramos: puntos [y, valor] ordenados por y. */
function piecewise(points: ReadonlyArray<readonly [number, number]>, y: number): number {
  if (y <= points[0][0]) return points[0][1];
  for (let index = 1; index < points.length; index += 1) {
    const [y0, v0] = points[index - 1];
    const [y1, v1] = points[index];
    if (y <= y1) return v0 + ((v1 - v0) * (y - y0)) / (y1 - y0);
  }
  return points[points.length - 1][1];
}

/** Medio ancho del torso a cierta altura (entre hombros, pecho, cintura y cadera). */
function torsoHalfWidth(y: number, m: Metrics): number {
  return piecewise(
    [
      [44, m.shoulders],
      [62, m.chest],
      [98, m.waist],
      [124, m.hips],
    ],
    y,
  );
}

/** Pierna izquierda: borde exterior e interior a cierta altura (cadera → rodilla → tobillo). */
function legEdges(y: number, m: Metrics): { outer: number; inner: number } {
  const knee = 8 + 5 * (m.hips / 20);
  return {
    outer:
      CENTER -
      piecewise(
        [
          [124, m.hips],
          [192, knee],
          [GROUND - 6, 10],
        ],
        y,
      ),
    inner:
      CENTER -
      piecewise(
        [
          [136, 1.5],
          [192, 4.5],
          [GROUND - 6, 4],
        ],
        y,
      ),
  };
}

/** Contorno de cuello, torso y piernas (sin brazos), simétrico. */
function bodyOutline(m: Metrics): string {
  const sideLeft: Array<[number, number]> = [
    [CENTER - 4.5, 33],
    [CENTER - 4.5, 40],
    [CENTER - m.shoulders, 45],
    [CENTER - m.chest, 62],
    [CENTER - m.waist, 98],
    [CENTER - m.hips, 124],
    [legEdges(192, m).outer, 192],
    [CENTER - 10, GROUND - 6],
    [CENTER - 4, GROUND - 6],
    [legEdges(192, m).inner, 192],
    [CENTER - 1.5, 136],
  ];
  const leftPath = sideLeft.map(([x, y], index) => `${index === 0 ? "M" : "L"} ${x.toFixed(1)} ${y}`).join(" ");
  const rightPath = [...sideLeft]
    .reverse()
    .map(([x, y]) => `L ${(2 * CENTER - x).toFixed(1)} ${y}`)
    .join(" ");
  return `${leftPath} L ${CENTER} 137 ${rightPath} Z`;
}

/** Brazo cerrado que cuelga junto al torso; `side` = -1 izquierdo, 1 derecho. */
function armOutline(m: Metrics, side: -1 | 1): string {
  const points: Array<[number, number]> = [
    [m.shoulders, 45],
    [m.shoulders + 5, 70],
    [m.shoulders + 7, 98],
    [m.shoulders + 5.5, 136],
    [m.shoulders + 2.5, 143],
    [m.shoulders - 0.5, 136],
    [m.shoulders, 98],
    [m.shoulders - 1.5, 60],
  ];
  return `${points.map(([offset, y], index) => `${index === 0 ? "M" : "L"} ${(CENTER + side * offset).toFixed(1)} ${y}`).join(" ")} Z`;
}

/** Silueta en wireframe, a escala de las proporciones del perfil (pantalla verde de la cabina). */
export function BodySilhouette({ profile }: { profile: Pick<ProfileDraft, "heightCm" | "weightKg" | "build" | "bodyShape"> }) {
  const m = silhouetteMetrics(profile);
  const torsoRings = [56, 70, 84, 98, 111, 124];
  const legRings = [148, 166, 184, 202, 220, 238];
  const topY = GROUND - (GROUND - HEAD_TOP) * m.scale;
  const label = [
    profile.heightCm && `${(profile.heightCm / 100).toFixed(2)} m`,
    profile.weightKg && `${profile.weightKg} kg`,
    profile.build && `complexión ${BUILD_LABELS[profile.build].toLowerCase()}`,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <svg viewBox="0 0 120 262" role="img" aria-label={`Silueta escaneada${label ? `: ${label}` : ""}`} className="crt-figure h-full w-full">
      <g fill="none" stroke="currentColor" strokeWidth={0.7} strokeLinejoin="round">
        {/* Regla de estatura */}
        <line x1={112} y1={GROUND} x2={112} y2={HEAD_TOP - 2} opacity={0.5} />
        {Array.from({ length: 11 }, (_, index) => {
          const y = GROUND - index * ((GROUND - HEAD_TOP + 2) / 10);
          return <line key={index} x1={index % 5 === 0 ? 106 : 109} y1={y} x2={112} y2={y} opacity={0.5} />;
        })}
        <line x1={CENTER} y1={topY} x2={112} y2={topY} strokeDasharray="2 2" opacity={0.7} />
        <line x1={16} y1={GROUND} x2={104} y2={GROUND} opacity={0.6} />

        <g transform={`translate(${(CENTER * (1 - m.scale)).toFixed(2)} ${(GROUND * (1 - m.scale)).toFixed(2)}) scale(${m.scale.toFixed(3)})`}>
          <ellipse cx={CENTER} cy={20} rx={10} ry={13} />
          <ellipse cx={CENTER} cy={20} rx={10} ry={4} opacity={0.5} />
          <line x1={CENTER} y1={7} x2={CENTER} y2={33} opacity={0.35} />
          <path d={bodyOutline(m)} strokeWidth={0.9} />
          <path d={armOutline(m, -1)} strokeWidth={0.8} />
          <path d={armOutline(m, 1)} strokeWidth={0.8} />
          {[80, 118].map((y) => (
            <g key={`a${y}`} opacity={0.5}>
              <ellipse cx={CENTER - m.shoulders - 3.2} cy={y} rx={3.4} ry={1.3} />
              <ellipse cx={CENTER + m.shoulders + 3.2} cy={y} rx={3.4} ry={1.3} />
            </g>
          ))}
          {torsoRings.map((y) => (
            <ellipse key={`t${y}`} cx={CENTER} cy={y} rx={torsoHalfWidth(y, m)} ry={2.4} opacity={0.55} />
          ))}
          {legRings.map((y) => {
            const { outer, inner } = legEdges(y, m);
            const rx = (inner - outer) / 2;
            const cx = (inner + outer) / 2;
            return (
              <g key={`l${y}`} opacity={0.55}>
                <ellipse cx={cx} cy={y} rx={rx} ry={1.8} />
                <ellipse cx={2 * CENTER - cx} cy={y} rx={rx} ry={1.8} />
              </g>
            );
          })}
          <line x1={CENTER} y1={40} x2={CENTER} y2={136} strokeDasharray="1.5 3" opacity={0.4} />
        </g>
      </g>
      {profile.heightCm && (
        <text x={104} y={Math.max(9, topY - 3)} textAnchor="end" fontSize={7} fill="currentColor" stroke="none">
          {(profile.heightCm / 100).toFixed(2)} m
        </text>
      )}
    </svg>
  );
}
