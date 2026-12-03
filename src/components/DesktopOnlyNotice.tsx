import { Monitor } from "lucide-react";
import { useLanguage } from "../locales/LanguageContext";

export function DesktopOnlyNotice() {
  const { t } = useLanguage();

  return (
    <main className="flex min-h-screen items-center justify-center bg-neutral-950 px-6 text-center text-neutral-100">
      <section className="max-w-md rounded-xl border border-neutral-800 bg-neutral-900/70 p-8 shadow-xl">
        <Monitor className="mx-auto h-10 w-10 text-cyan-300" aria-hidden="true" />
        <h1 className="mt-4 text-lg font-semibold">CyberFiles</h1>
        <p className="mt-3 text-sm leading-relaxed text-neutral-300">
{t.core.desktopOnlyMessage}
        </p>
      </section>
    </main>
  );
}
