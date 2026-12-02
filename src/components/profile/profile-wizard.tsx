"use client";

import { FirebaseError } from "firebase/app";
import { Check } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type ComponentType } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { useProfile } from "@/lib/data/profile-context";
import { saveProfile } from "@/lib/data/profile";
import { useCurrentUser } from "@/lib/firebase/auth-context";
import {
  firstIncompleteStep,
  ONBOARDING_STEPS,
  type OnboardingStepKey,
  type ProfileDraft,
} from "@/lib/schemas/profile";
import { BasicsStep, BodyStep, ColoringStep, SizesStep, TasteStep, type StepProps } from "./profile-steps";

const STEP_COMPONENTS: Record<OnboardingStepKey, ComponentType<StepProps>> = {
  basicos: BasicsStep,
  cuerpo: BodyStep,
  colorimetria: ColoringStep,
  tallas: SizesStep,
  gustos: TasteStep,
};

const STEP_INTROS: Record<OnboardingStepKey, string> = {
  basicos: "Empecemos por lo básico.",
  cuerpo: "Tus proporciones ayudan a la IA a elegir cortes que te favorezcan.",
  colorimetria: "Los colores que mejor te van dependen de tu piel.",
  tallas: "Para recomendarte tallas en las compras.",
  gustos: "Lo que te gusta (y lo que no).",
};

function toFieldErrors(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path.map(String).join(".");
    errors[key] ??= issue.message;
  }
  return errors;
}

function describeSaveError(error: unknown): string {
  if (error instanceof FirebaseError && error.code === "permission-denied") {
    return "Firestore rechazó el guardado. ¿Ya se publicaron las reglas de seguridad?";
  }
  return "No se pudo guardar. Revisa tu conexión e intenta de nuevo.";
}

export function ProfileWizard() {
  const user = useCurrentUser();
  const profile = useProfile();
  const router = useRouter();

  const ready = profile.status === "ready" ? profile : null;
  const editing = Boolean(ready?.complete);

  const [draft, setDraft] = useState<ProfileDraft>(() => ({
    displayName: user.displayName ?? undefined,
    styles: [],
    favoriteColors: [],
    avoidColors: [],
    ...ready?.profile,
  }));
  const [step, setStep] = useState(() => (editing ? 0 : firstIncompleteStep(draft)));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "error" | "success"; text: string } | null>(null);

  const current = ONBOARDING_STEPS[step];
  const StepComponent = STEP_COMPONENTS[current.key];
  const isLast = step === ONBOARDING_STEPS.length - 1;

  function update(patch: ProfileDraft) {
    setDraft((previous) => ({ ...previous, ...patch }));
    setMessage(null);
  }

  async function submitStep() {
    const result = current.schema.safeParse(draft);
    if (!result.success) {
      setErrors(toFieldErrors(result.error.issues));
      setMessage({ kind: "error", text: "Revisa los campos marcados." });
      return;
    }
    setErrors({});
    setSaving(true);
    setMessage(null);
    try {
      const finishing = isLast && !editing;
      await saveProfile(user.uid, { ...result.data, ...(finishing ? { onboardingCompleted: true } : {}) }, { isNew: !ready?.exists });
      if (finishing) {
        router.replace("/closet");
        return;
      }
      if (editing) {
        setMessage({ kind: "success", text: "Cambios guardados." });
      } else {
        setStep(step + 1);
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    } catch (error) {
      setMessage({ kind: "error", text: describeSaveError(error) });
    } finally {
      setSaving(false);
    }
  }

  return (
    // w-full: dentro de un contenedor flex, sin él el formulario toma el ancho de las pestañas y se sale en celular.
    <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">
          {editing ? "Mi perfil" : `Paso ${step + 1} de ${ONBOARDING_STEPS.length}`}
        </p>
        <h1 className="mt-1 font-display text-2xl font-extrabold uppercase tracking-wide md:text-3xl">
          {editing ? "Tu perfil" : "Arma tu perfil"}
        </h1>
        <p className="mt-1 text-sm text-muted">{STEP_INTROS[current.key]}</p>
      </div>

      <ol className="no-scrollbar flex gap-2 overflow-x-auto" aria-label="Pasos del perfil">
        {ONBOARDING_STEPS.map((item, index) => {
          const done = editing || index < step;
          const active = index === step;
          const clickable = editing || index < step;
          return (
            <li key={item.key} className="shrink-0">
              <button
                type="button"
                disabled={!clickable || active}
                onClick={() => {
                  setStep(index);
                  setErrors({});
                  setMessage(null);
                }}
                aria-current={active ? "step" : undefined}
                className={cn(
                  "flex items-center gap-2 border px-3 py-2 text-sm",
                  active ? "border-ink bg-ink text-paper" : done ? "border-ink" : "border-line text-muted",
                  clickable && !active && "hover:bg-surface",
                )}
              >
                <span
                  className={cn(
                    "flex size-5 items-center justify-center rounded-full text-[11px] font-bold",
                    active ? "bg-paper text-ink" : done ? "bg-ink text-paper" : "bg-surface",
                  )}
                >
                  {done && !active ? <Check className="size-3" /> : index + 1}
                </span>
                {item.label}
              </button>
            </li>
          );
        })}
      </ol>

      <section className="border border-line p-5 md:p-7">
        <StepComponent draft={draft} update={update} errors={errors} />
      </section>

      {message && (
        <p role={message.kind === "error" ? "alert" : "status"} className={cn("text-sm", message.kind === "error" ? "text-danger" : "text-success")}>
          {message.text}
        </p>
      )}

      {/* En celular los botones van a todo el ancho, el principal arriba. */}
      <div className="flex flex-wrap-reverse items-center gap-3">
        {!editing && step > 0 && (
          <Button variant="secondary" onClick={() => setStep(step - 1)} disabled={saving} className="max-sm:w-full">
            Atrás
          </Button>
        )}
        <Button onClick={submitStep} disabled={saving} size="lg" className="ml-auto max-sm:w-full">
          {saving ? "Guardando…" : editing ? "Guardar cambios" : isLast ? "Entrar a mi clóset" : "Siguiente"}
        </Button>
      </div>
    </div>
  );
}
