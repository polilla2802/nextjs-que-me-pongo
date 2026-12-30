# ¿Qué me pongo?

Tu clóset como tienda y una cabina con IA que te dice qué ponerte. Subes tus prendas, la app las etiqueta,
las navegas como en una tienda en línea y La Cabina te arma outfits según la ocasión, la formalidad y la
temporada. Después te los "pone" en una foto tuya.

## Qué hace

- **Clóset como tienda:** cuadrícula de prendas con filtros por color, tipo, talla, formalidad, temporada y
  estilo, búsqueda y orden. Cada prenda tiene hasta 6 fotos: la IA que llena la ficha las ve todas (un estampado
  puede ir atrás) y el probador usa la principal.
- **Estado de la prenda:** lo marcas tú como nueva, usada o vieja y, si quieres afinarlo, con una calificación del
  1 al 10. Si la tiene, esa manda (sin ella: nueva = 10, usada = 8, vieja = 4). 4 o menos cuenta como gastada y 5 o
  6 como «con detalles». Cuenta en la calificación de la prenda (en «te queda»), en la de los outfits (en algo
  arreglado una gastada resta 2 puntos y una con detalles 0.8) y en la depuración.
- **Alta de prendas con IA:** tomas las fotos (frente, espalda, detalles) y Claude (Haiku) llena la ficha viéndolas
  todas: tipo, colores, formalidad, temporada, estampado y dónde va (frente, espalda o los dos), la vista de cada
  foto, ocasiones y estilo. Tú la corriges antes de guardar; si agregas fotos después, puede volver a analizarla.
  Las ocasiones a las que un tipo nunca va (unos pants al trabajo) ni se ofrecen.
- **La Cabina:** eliges formalidad, temporada y ocasión, y Claude (Sonnet) propone outfits con tu clóset. Las
  reglas de moda del código (`src/lib/cabina/outfit-rules.ts`) filtran el clóset antes (temporada, formalidad y
  lo que no va con la ocasión), descartan los que rompen una regla dura y eligen los 3 mejores. La calificación
  mide qué tan bien se ve, no qué tan formal es (un casual bien combinado puede sacar 10): cuenta los colores (con
  el círculo cromático de los pintores, el de moda), que las prendas vayan parejas en formalidad, la ocasión, el
  calzado, un punto de interés, tus colores (favoritos y subtono), el estado de la ropa y la proporción. Una gorra o
  un calzado estampado con otro estampado resta poco; dos prendas principales estampadas rompen una regla dura. La
  formalidad pedida, el clima y la rotación solo desempatan al elegir.
- **Clima:** con la ciudad de tu perfil, o con «Usar mi ubicación» (redondeada a ~1 km, solo esa vez y sin
  guardarla), La Cabina consulta el pronóstico de hoy o mañana en [Open-Meteo](https://open-meteo.com/): elige
  la temporada, avisa si va a llover o a hacer frío y le pasa el clima a Claude. A Claude solo le llegan los
  números del clima, nunca la ciudad ni la ubicación.
- **Lavandería:** en el detalle de cada prenda, «A la lavandería» y «Ya está limpia»; en el clóset, «Lavé todo».
  Nada cambia solo. La Cabina no usa lo que está en la lavandería y el estilista no lo propone en sus outfits,
  pero sí lo cuenta en la calificación de una prenda (sigue siendo tuya).
- **El estilista:** analiza un outfit o una prenda y le pone calificación, con las reglas de moda como base.
  De una prenda, también propone outfits con tu clóset. La calificación de una prenda va mitad por qué tan versátil
  es (con cuántas prendas de tu clóset combina, si sirve todo el año, qué tan fácil se combina) y mitad por qué tan
  bien te queda (tus colores y tu subtono, el corte que te gusta, tus estilos y su estado). Si cambian las reglas
  (`RULES_VERSION`), los análisis de antes quedan marcados como de antes y se pueden volver a pedir.
- **Depurar:** las reglas (gratis) marcan las prendas que vale la pena revisar: viejas, sin usar en meses, que
  combinan con poco, repetidas o de un color que evitas (las favoritas, las que usas y las que salen en tus outfits
  quedan protegidas, salvo las viejas). El estilista (Claude Sonnet, solo fichas de texto) opina si depurar cada una,
  a dónde va (donar, regalar, vender o reciclar) y con qué reemplazarla; los reemplazos pasan a una lista de SHEIN.
  Una prenda depurada sale del clóset con su destino y se puede regresar. La última revisión y lo que eliges
  conservar se guardan en el navegador.
- **Probador:** te prueba el outfit en tu foto de cuerpo completo con FASHN, prenda por prenda, y muestra
  cuánto cuesta antes de generar.
- **Compras en SHEIN:** dices qué buscas (o eliges un atajo) y Claude (Sonnet) revisa tu clóset y arma una
  lista de lo que te falta, con tu talla, un precio estimado en MXN y con qué de tu clóset combina. Cada prenda
  lleva un link al buscador de shein.com.mx (la app no consulta SHEIN). Si lo encuentras, subes la foto del
  producto y te lo pruebas con FASHN. Lo que le falta a tu clóset en La Cabina también lleva su link.
- **Compartir:** un link público de una prenda o un outfit, con el análisis del estilista si quieres. No
  muestra precio, talla, estado ni cuántas veces la usaste.

## Cómo está hecha

- **Next.js 16** (App Router con Cache Components), React 19 y Tailwind 4.
- **Firebase:** Auth con Google, Firestore y Storage. El navegador lee y escribe directo, protegido por
  `firestore.rules` y `storage.rules`. No hay Admin SDK.
- **El servidor solo tiene las rutas de IA** (`src/app/api/ai/*`). Cada una verifica el token de Firebase y
  que el correo esté en `AI_ALLOWED_EMAILS`. Las llaves de Claude y FASHN nunca llegan al navegador.
- **La página pública de un link** (`/compartir/[id]`) la dibuja el servidor, leyendo Firestore con su API
  REST.
- **El clima** lo pide el navegador directo a Open-Meteo (gratis, sin llave). El pronóstico se recuerda media
  hora.

## Preparar el proyecto

1. Instala Node 20 o más reciente y corre `npm install`.
2. Copia `.env.example` a `.env.development` (para `npm run dev`) y a `.env.production` (para `npm run build`
   y `npm run start`), y llena los valores. Ninguno de los dos se sube a git.
3. Firebase usa dos proyectos, definidos en `.firebaserc`: `dev` (nextjs-que-me-pongo-dev) y `prod`
   (nextjs-que-me-pongo-prod). Cada archivo `.env` apunta al suyo. Los dos necesitan el plan Blaze, el login con
   Google, una base de Firestore y un bucket de Storage.

| Variable | Dónde se usa | Para qué |
|---|---|---|
| `NEXT_PUBLIC_FIREBASE_*` | Navegador | La configuración web del proyecto de Firebase. Son públicas por diseño. |
| `NEXT_PUBLIC_SITE_URL` | Navegador | La dirección pública para armar los links de Compartir. Vacía, usa la del navegador. |
| `NEXT_PUBLIC_USE_FIREBASE_EMULATORS` | Navegador | `true` para usar los emuladores (lo pone `npm run dev:emulators`). |
| `AI_ALLOWED_EMAILS` | Servidor | Correos que pueden usar la IA, separados por coma. |
| `ANTHROPIC_API_KEY` | Servidor | La llave de Claude. |
| `CLAUDE_TAG_MODEL`, `CLAUDE_SUGGEST_MODEL`, `CLAUDE_ANALYSIS_MODEL` | Servidor | El modelo para etiquetar, para La Cabina y las listas de SHEIN, y para el estilista. |
| `FASHN_API_KEY`, `FASHN_MODEL` | Servidor | La llave y el modelo del probador. |
| `TRYON_SIGNING_SECRET` | Servidor | Opcional: firma los trabajos del probador. Vacía, usa `FASHN_API_KEY`. |

Las variables del servidor **nunca** llevan el prefijo `NEXT_PUBLIC_`: con él, Next las mandaría al navegador.

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run dev` | La app en http://localhost:3000, con el proyecto de Firebase de dev. |
| `npm run build` / `npm run start` | Build de producción y servirlo, con el proyecto de prod. |
| `npm run lint` / `npm run typecheck` | ESLint y TypeScript. |
| `npm test` | Pruebas unitarias (Vitest). No gastan nada. |
| `npm run test:ai` | Pruebas reales contra Claude: **cuestan** unos centavos. Cada una se prende con su variable, por ejemplo `TEST_SHOPPING=1 npm run test:ai`. |
| `npm run test:rules` | Pruebas de las reglas de seguridad con los emuladores. Piden Java 21. |
| `npm run emulators` + `npm run dev:emulators` | La app contra los emuladores locales de Firebase, sin tocar los proyectos reales. |
| `npm run fashn:test` | Prueba de calidad y costo de FASHN (gasta créditos). |
| `npm run icons` | Regenera los íconos de la app desde `scripts/generate-icons.mjs`. |

## Reglas de seguridad

Las reglas viven en `firestore.rules` y `storage.rules`, y se publican en los **dos** proyectos. Primero se
validan con `--dry-run`:

```bash
npx firebase deploy --only firestore:rules,storage --project dev --dry-run
npx firebase deploy --only firestore:rules,storage --project dev
npx firebase deploy --only firestore:rules,storage --project prod
```

Un `firebase deploy` sin `--project` solo publica en dev.

## Publicar en Vercel

La app se publica en Vercel (plan Hobby, gratis para uso personal). Cada push se publica solo:

| Rama | En Vercel | Firebase |
|---|---|---|
| `mint` | Producción: la dirección que se comparte | prod |
| `dev` | Vista previa: solo la abres tú, con tu sesión de Vercel | dev |
| `huellas-de-estilo` | No se publica (`vercel.json`): FashionSigLIP no cabe en una función de Vercel | — |

**La primera vez:**

1. En vercel.com, **Add New → Project** e importa el repo. Vercel reconoce Next.js; el build no se cambia.
2. Antes de **Deploy**, en **Environment Variables**, agrega las variables de la tabla de arriba. Vercel acepta
   pegar un `.env` completo en el primer campo.
   - **Production:** los valores de `.env.production`, y en `NEXT_PUBLIC_SITE_URL` la dirección de producción
     (por ejemplo, `https://que-me-pongo.vercel.app`).
   - **Preview:** los valores de `.env.development`, con `NEXT_PUBLIC_SITE_URL` vacía.
   - Nunca agregues `NEXT_PUBLIC_USE_FIREBASE_EMULATORS` ni `FIREBASE_AUTH_EMULATOR_HOST`.
3. En la consola de Firebase, en **Authentication → Settings → Authorized domains**, agrega:
   - en prod, la dirección de producción;
   - en dev, la de la vista previa de `dev` (`<proyecto>-git-dev-<tu-cuenta>.vercel.app`).

   Sin esto, «Entrar con Google» falla con `auth/unauthorized-domain`.

**Después:**

- Las variables `NEXT_PUBLIC_*` se copian al código al construir: si cambias una, vuelve a publicar
  (**Deployments → Redeploy**).
- Las rutas de IA tardan hasta 120 s; en Hobby el límite es de 300 s.
- Vercel acepta hasta 4.5 MB por petición. Las fotos se comprimen a menos de 1 MB antes de enviarse.

## Estructura

```
src/app/               rutas: (app) es la parte privada; compartir/[id] es pública; api/ai son las rutas de IA
src/components/        componentes por sección: closet, cabina, outfit, tryon, share, store, profile, ui…
src/lib/cabina/        reglas de moda y calificaciones (corren en el navegador y en el servidor)
src/lib/data/          lectura y escritura en Firestore y Storage, y los contextos de React
src/lib/schemas/       tipos y validación con zod
src/lib/server/        solo servidor: autenticación, Claude, FASHN, prompts
tests/unit/            pruebas unitarias
tests/integration/     pruebas reales contra Claude
tests/rules/           pruebas de las reglas de seguridad
scripts/               prueba de FASHN y generador de íconos
```

## Ramas

- `dev`: donde se trabaja. Vercel la publica como vista previa.
- `mint`: la rama principal, para los pull requests. Vercel la publica en producción.
- `huellas-de-estilo`: las huellas de estilo con FashionSigLIP y el servidor de IA para una PC con GPU
  (`gpu-server/`). Se queda aparte, y fuera de Vercel, hasta que Next deje de cargar modelos.

## Costos aproximados

- **Probador (FASHN):** 1 o 2 créditos por prenda, de $1.47 a $2.94 MXN.
- **Estilista (Claude Sonnet):** de 15 a 35 centavos por análisis.
- **La Cabina (Claude Sonnet):** de 26 a 60 centavos por generación.
- **Lista de SHEIN (Claude Sonnet):** unos 46 centavos la primera (medido con un clóset de 7 prendas); las
  siguientes, menos, porque reusan la caché del perfil y el clóset.
- **Depurar con el estilista (Claude Sonnet):** unos 44 centavos (medido con un clóset de 9 prendas y 4 por
  revisar); las reglas que marcan qué revisar son gratis.
- **Etiquetar una prenda (Claude Haiku):** de 1 a 2 centavos, según cuántas fotos tenga (las extra van reducidas).
- **Clima (Open-Meteo):** gratis para uso no comercial; pide citar la fuente, y la tarjeta del clima la cita.
- **Firebase:** el nivel gratuito alcanza para uso personal.
