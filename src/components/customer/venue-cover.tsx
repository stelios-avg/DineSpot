import { cn } from "@/lib/cn";

const GRADIENTS: Record<string, string> = {
  Mediterranean: "from-sky-400 to-indigo-500",
  Seafood: "from-cyan-400 to-blue-600",
  Italian: "from-rose-400 to-orange-400",
  Steakhouse: "from-stone-600 to-red-800",
  Asian: "from-fuchsia-500 to-rose-500",
  Meze: "from-amber-400 to-orange-600",
  "Cafe & Brunch": "from-yellow-300 to-amber-500",
  "Bar & Cocktails": "from-violet-500 to-indigo-800",
};

/** Cover image when the venue has one, otherwise a category-coloured placeholder. */
export function VenueCover({
  category,
  imageUrl,
  name,
  className,
}: {
  category: string;
  imageUrl?: string | null;
  name: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "relative overflow-hidden bg-gradient-to-br",
        GRADIENTS[category] ?? "from-slate-400 to-slate-600",
        className,
      )}
      style={imageUrl ? { backgroundImage: `url(${JSON.stringify(imageUrl)})`, backgroundSize: "cover", backgroundPosition: "center" } : undefined}
    >
      {!imageUrl && (
        <span className="absolute -right-3 -bottom-6 text-[7rem] leading-none font-black text-white/15 select-none" aria-hidden="true">
          {name.charAt(0)}
        </span>
      )}
    </div>
  );
}
