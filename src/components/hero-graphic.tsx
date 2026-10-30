import Image from "next/image";

export function HeroGraphic({ priority = false }: { priority?: boolean }) {
  return (
    <div className="hero-construction-visual" aria-hidden="true">
      <Image
        src="/images/heroes/constat-hero-building.png"
        alt=""
        fill
        className="hero-still-image"
        preload={priority}
        sizes="(max-width: 700px) 86vw, (max-width: 1000px) 55vw, 54vw"
      />
      <span className="hero-photo-fade" aria-hidden="true" />
    </div>
  );
}
