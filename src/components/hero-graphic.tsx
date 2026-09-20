"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type CSSProperties } from "react";

const DISPLAY_DURATION_MS = 5000;
const LOAD_RETRY_MS = 250;

const heroImages = [
  {
    src: "/images/heroes/constat-hero-building.png",
    position: "center 80%",
  },
  {
    src: "/images/heroes/constat-hero-road.png",
    position: "center bottom",
  },
  {
    src: "/images/heroes/constat-hero-bridge.png",
    position: "center 72%",
  },
  {
    src: "/images/heroes/constat-hero-canal.png",
    position: "center bottom",
  },
  {
    src: "/images/heroes/constat-hero-box-drain.png",
    position: "center 82%",
  },
  {
    src: "/images/heroes/constat-hero-railway.png",
    position: "center bottom",
  },
] as const;

type HeroImageStyle = CSSProperties & {
  "--hero-position": string;
  "--hero-mobile-position": string;
};

export function HeroGraphic({ priority = false }: { priority?: boolean }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(false);
  const loadedImages = useRef(new Set<number>());

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updateMotionPreference = () => {
      setReduceMotion(mediaQuery.matches);
      if (mediaQuery.matches) setActiveIndex(0);
    };

    updateMotionPreference();
    mediaQuery.addEventListener("change", updateMotionPreference);

    return () => {
      mediaQuery.removeEventListener("change", updateMotionPreference);
    };
  }, []);

  useEffect(() => {
    if (reduceMotion) return;

    let timeoutId: number | undefined;
    const nextIndex = (activeIndex + 1) % heroImages.length;

    const clearRotation = () => {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    };

    const scheduleRotation = (delay = DISPLAY_DURATION_MS) => {
      clearRotation();
      timeoutId = window.setTimeout(() => {
        if (document.hidden) return;

        if (loadedImages.current.has(nextIndex)) {
          setActiveIndex(nextIndex);
          return;
        }

        scheduleRotation(LOAD_RETRY_MS);
      }, delay);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        clearRotation();
        return;
      }

      scheduleRotation();
    };

    if (!document.hidden) scheduleRotation();
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      clearRotation();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [activeIndex, reduceMotion]);

  return (
    <div className="hero-construction-visual" aria-hidden="true">
      {heroImages.map((image, index) => {
        const shouldPreload = priority && index === 0;
        const style: HeroImageStyle = {
          "--hero-position": image.position,
          "--hero-mobile-position": "center bottom",
        };

        return (
          <Image
            key={image.src}
            src={image.src}
            alt=""
            fill
            className={`hero-rotation-image${
              index === activeIndex ? " is-active" : ""
            }`}
            preload={shouldPreload}
            loading={shouldPreload ? undefined : "eager"}
            sizes="(max-width: 700px) 86vw, (max-width: 1000px) 55vw, 54vw"
            style={style}
            onLoad={() => loadedImages.current.add(index)}
          />
        );
      })}
      <span className="hero-photo-fade" aria-hidden="true" />
    </div>
  );
}
