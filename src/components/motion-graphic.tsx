"use client";

import { useEffect, useId, useRef } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { createMotionArtwork } from "./motion-artwork";
import type { GraphicKind } from "@/lib/motion-graphic-identity";
import { motionPlaybackState } from "@/lib/motion-playback";

gsap.registerPlugin(useGSAP);

type PreviewTheme = "light" | "dark";

function StaticArtwork({ kind }: { kind: GraphicKind }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg className="motion-static-fallback" viewBox="0 0 240 180" role="presentation" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-front`} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#a8acb1" /><stop offset=".5" stopColor="#5b6066" /><stop offset="1" stopColor="#202328" /></linearGradient>
        <linearGradient id={`${id}-edge`} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#eef0f2" /><stop offset="1" stopColor="#6e747a" /></linearGradient>
      </defs>
      {kind === "attendance" ? <g>
        <rect x="56" y="34" width="128" height="113" rx="11" fill={`url(#${id}-front)`} stroke="#8a9096" />
        <path d="M82 31v20m76-20v20" stroke={`url(#${id}-edge)`} strokeWidth="8" strokeLinecap="round" />
        <path d="M76 66h88M76 84h47M76 102h47M76 120h47" stroke="#bec2c6" strokeWidth="4" strokeLinecap="round" />
        <path d="m137 107 11 11 19-23" fill="none" stroke="#f1f2f3" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      </g> : kind === "machinery" ? <g>
        <rect x="44" y="35" width="152" height="112" rx="12" fill={`url(#${id}-front)`} stroke="#81878d" />
        <path d="M94 63 100 51l14 3 7-12 13 8 13-6 8 12 15 1 2 15 13 8-6 14 8 12-11 10-3 15-15 1-8 12-13-6-13 8-9-11-15 2-3-15-13-8 6-13-9-12 11-11Z" transform="translate(-18 -2) scale(.83)" fill="#626970" stroke="#a3a9af" strokeWidth="3" />
        <circle cx="92" cy="88" r="12" fill="#24272b" stroke="#d9dcdf" strokeWidth="4" />
        <circle cx="154" cy="103" r="23" fill="#656b72" stroke="#aeb3b8" strokeWidth="4" />
        <circle cx="154" cy="103" r="7" fill="#24272b" stroke="#dde0e2" strokeWidth="3" />
      </g> : <g>
        <rect x="63" y="30" width="105" height="117" rx="9" fill="#41464c" stroke="#777d83" />
        <rect x="73" y="39" width="105" height="117" rx="9" fill="#30343a" stroke="#93999f" />
        <rect x="82" y="49" width="105" height="117" rx="9" fill={`url(#${id}-front)`} stroke="#aab0b5" />
        <path d="M99 75h70M99 91h70M99 107h70M99 123h70" stroke="#d9dcde" strokeWidth="4" strokeLinecap="round" />
      </g>}
    </svg>
  );
}

export function MotionGraphic({ theme, kind, description, playing, reducedMotion }: {
  theme: PreviewTheme;
  kind: GraphicKind;
  description: string;
  playing: boolean;
  reducedMotion: boolean;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const haloRef = useRef<HTMLDivElement>(null);
  const syncPlaybackRef = useRef<(() => void) | null>(null);
  const playbackRef = useRef({ playing, reducedMotion });

  useGSAP(() => {
    const stage = stageRef.current;
    const halo = haloRef.current;
    if (!stage || !halo) return;

    let renderer: THREE.WebGLRenderer;
    try {
      if (process.env.NODE_ENV === "development" && new URLSearchParams(window.location.search).has("no-webgl"))
        throw new Error("Local static fallback preview");
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" });
    } catch {
      stage.dataset.animationState = "unavailable";
      stage.dataset.webgl = "unavailable";
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = theme === "dark" ? 1.19 : 1.1;
    renderer.domElement.setAttribute("aria-hidden", "true");
    stage.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const room = new RoomEnvironment();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const environment = pmrem.fromScene(room);
    scene.environment = environment.texture;
    const camera = new THREE.PerspectiveCamera(31, 1, 0.1, 30);
    camera.position.set(3.8, 2.5, 6.8);
    camera.lookAt(0, 0, 0);
    const artwork = createMotionArtwork(kind, scene);

    const key = new THREE.DirectionalLight(0xffffff, theme === "dark" ? 2.35 : 2.05);
    const rim = new THREE.DirectionalLight(0xffffff, theme === "dark" ? 1.75 : 1.25);
    scene.add(key, rim, new THREE.AmbientLight(0xffffff, theme === "dark" ? 0.5 : 0.68));

    const render = () => renderer.render(scene, camera);
    const size = () => {
      const { width, height } = stage.getBoundingClientRect();
      if (!width || !height) return;
      renderer.setSize(width, height, false);
      if (width < 260) camera.position.set(3.05, 2.05, 5.45);
      else camera.position.set(3.8, 2.5, 6.8);
      camera.lookAt(0, 0, 0);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      render();
      stage.dataset.webgl = "ready";
    };
    const resizeObserver = new ResizeObserver(size);
    resizeObserver.observe(stage);

    const phase = { angle: 0 };
    const applyFrame = () => {
      const a = phase.angle;
      artwork.root.rotation.y = -0.16 + 0.19 * Math.sin(a);
      artwork.root.rotation.x = -0.06 + 0.045 * Math.sin(a + 0.7);
      artwork.root.rotation.z = 0.018 * Math.sin(a + 1.1);
      artwork.root.position.y = 0.035 * Math.sin(a - 0.5);
      artwork.updateDetail(a);
      key.position.set(4.6 * Math.cos(a), 4.8, 4 + 2 * Math.sin(a));
      rim.position.set(-4 + 1.1 * Math.sin(a), 2.7, -4);
      rim.intensity = (theme === "dark" ? 1.75 : 1.25) + 0.2 * Math.sin(a + 0.8);
      halo.style.opacity = String((theme === "dark" ? 0.46 : 0.27) + 0.07 * Math.sin(a - 0.35));
      stage.dataset.phase = a.toFixed(3);
      render();
    };

    const timeline = gsap.timeline({ repeat: -1, paused: true });
    timeline.to(phase, { angle: Math.PI * 2, duration: 12, ease: "none", onUpdate: applyFrame });

    let inView = false;
    const syncPlayback = () => {
      const { playing: wantsMotion, reducedMotion: reduce } = playbackRef.current;
      const state = motionPlaybackState({
        requested: wantsMotion,
        reducedMotion: reduce,
        inView,
        pageVisible: !document.hidden,
      });
      if (state === "reduced-motion") {
        timeline.pause().progress(0.72 / (Math.PI * 2));
        stage.dataset.animationState = "reduced-motion";
      } else if (state === "playing") {
        timeline.play();
        stage.dataset.animationState = "playing";
      } else {
        timeline.pause();
        stage.dataset.animationState = "paused";
      }
    };
    syncPlaybackRef.current = syncPlayback;
    const observer = new IntersectionObserver((entries) => {
      inView = entries[0]?.isIntersecting ?? false;
      syncPlayback();
    }, { threshold: 0.08 });
    observer.observe(stage);
    document.addEventListener("visibilitychange", syncPlayback);
    size();
    applyFrame();
    syncPlayback();

    return () => {
      syncPlaybackRef.current = null;
      observer.disconnect();
      resizeObserver.disconnect();
      document.removeEventListener("visibilitychange", syncPlayback);
      timeline.kill();
      environment.dispose();
      pmrem.dispose();
      room.dispose();
      artwork.dispose();
      scene.environment = null;
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, { scope: stageRef, dependencies: [theme, kind], revertOnUpdate: true });

  useEffect(() => {
    playbackRef.current = { playing, reducedMotion };
    syncPlaybackRef.current?.();
  }, [playing, reducedMotion]);

  return (
    <div className={`motion-stage motion-stage-${theme}`} ref={stageRef} data-artwork-kind={kind} role="img" aria-label={description}>
      <div className="motion-halo" ref={haloRef} aria-hidden="true" />
      <div className="motion-shadow" aria-hidden="true" />
      <StaticArtwork kind={kind} />
    </div>
  );
}
