import { Shirt, ShoppingBag, Sparkles } from "lucide-react";
import { LandingCta } from "@/components/auth/landing-cta";
import { Wordmark } from "@/components/brand/wordmark";

const PLATES = ["Formal", "Semi formal", "Semi casual", "Casual", "Invierno", "Verano"];

const FEATURES = [
  {
    icon: Shirt,
    title: "Tu clóset, como tienda",
    text: "Toma foto a tus prendas; la IA las etiqueta y las filtras por color, tipo, formalidad y temporada.",
  },
  {
    icon: Sparkles,
    title: "La Cabina",
    text: "Elige la ocasión y te arma el outfit con tu ropa. Luego te lo prueba en una foto tuya.",
  },
  {
    icon: ShoppingBag,
    title: "Compras en SHEIN",
    text: "Te dice qué te falta, en qué talla y cuánto cuesta aprox., con el link para buscarlo.",
  },
];

export default function Home() {
  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4">
          <Wordmark className="text-lg md:text-2xl" />
          <span className="hidden text-xs font-semibold uppercase tracking-[0.2em] text-muted min-[380px]:inline">Beta personal</span>
        </div>
      </header>

      <main className="flex-1">
        <section className="mx-auto grid max-w-7xl items-center gap-10 px-4 py-12 md:grid-cols-[1.1fr_1fr] md:py-20">
          <div className="flex flex-col gap-6">
            <p className="text-xs font-bold uppercase tracking-[0.25em] text-accent">Tu clóset con inteligencia artificial</p>
            <h1 className="font-display text-4xl font-extrabold uppercase leading-[1.05] tracking-wide md:text-6xl">
              ¿Qué me
              <br />
              pongo hoy?
            </h1>
            <p className="max-w-lg text-base text-muted md:text-lg">
              Sube tu ropa, filtra como en una tienda y deja que La Cabina elija tu outfit según la ocasión, tu cuerpo y
              tu estilo.
            </p>
            <LandingCta />
          </div>

          <CabinaTeaser />
        </section>

        <section className="border-t border-line bg-surface">
          <div className="mx-auto grid max-w-7xl gap-px px-4 py-12 md:grid-cols-3 md:gap-6">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <article key={title} className="flex flex-col gap-3 bg-paper p-6">
                <Icon className="size-7" strokeWidth={1.5} aria-hidden />
                <h2 className="font-display text-lg font-bold uppercase tracking-wide">{title}</h2>
                <p className="text-sm text-muted">{text}</p>
              </article>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-line py-6 text-center text-xs text-muted">
        Hecho para decidir qué ponerte en segundos.
      </footer>
    </div>
  );
}

/** Adelanto de la cabina: tablero de madera con placas de latón junto al cilindro con tubos de neón. */
function CabinaTeaser() {
  return (
    <div
      aria-hidden
      className="relative mx-auto flex w-full max-w-md items-end justify-center gap-3 overflow-hidden sm:gap-5 bg-[radial-gradient(circle_at_30%_20%,#9db4ea_0%,#6c8fd6_45%,#3c5596_100%)] px-4 pb-8 pt-10 sm:px-6"
    >
      {/* Tablero */}
      <div className="flex w-32 shrink-0 flex-col gap-1.5 border-4 sm:w-40 border-[#6b4423] bg-[repeating-linear-gradient(90deg,#8a5a2b_0px,#9c6a35_6px,#8a5a2b_12px)] p-2.5 shadow-xl">
        <div className="bg-[linear-gradient(180deg,#e8d29b,#c9a15b)] px-2 py-1 text-center font-serif text-[11px] italic text-[#3a2a12]">
          La Cabina
        </div>
        {PLATES.map((plate, index) => (
          <div key={plate} className="flex items-center gap-1.5">
            <span className="flex-1 bg-[linear-gradient(180deg,#e2cb92,#b8904c)] px-1.5 py-0.5 font-serif text-[10px] italic text-[#3a2a12]">
              {plate}
            </span>
            <span className={`size-3.5 border border-[#3a2a12] ${index === 0 ? "bg-[#ffb4a2] shadow-[0_0_6px_#ff8a6a]" : "bg-[#f3efe6]"}`} />
          </div>
        ))}
      </div>

      {/* Cilindro */}
      <div className="relative h-56 w-28 shrink-0 sm:h-64 sm:w-36">
        <div className="absolute inset-x-0 top-0 h-5 rounded-t-[50%] border-2 border-brass bg-[#c8492b]" />
        <div className="absolute inset-x-0 top-3 bottom-4 border-x-4 border-brass bg-[linear-gradient(90deg,#9b3420,#e8552d_40%,#f07a52_55%,#b53d24)]">
          <div className="absolute inset-x-6 top-6 bottom-4 border-2 border-brass bg-[linear-gradient(180deg,#f5f1ea,#dfe9f7)]">
            <div className="absolute inset-0 bg-[radial-gradient(circle,#2ee6f066_1px,transparent_1.5px)] bg-[length:6px_6px]" />
          </div>
        </div>
        <div className="absolute inset-x-[-10px] bottom-0 h-6 rounded-[50%] border-2 border-brass bg-[#b8904c]" />
        {["-left-3.5", "-right-3.5"].map((side) => (
          <span
            key={side}
            className={`absolute top-2 bottom-3 w-2.5 rounded-full bg-neon shadow-[0_0_14px_4px_#2ee6f0aa] motion-safe:animate-pulse ${side}`}
          />
        ))}
      </div>
    </div>
  );
}
