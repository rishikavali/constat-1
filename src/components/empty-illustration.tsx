import { useId } from "react";

export type EmptyIllustrationKind = "sites" | "work" | "employees" | "materials" | "machinery" | "records" | "attendance";

/** Static illustration with a fixed viewBox to preserve empty-state layout. */
export function EmptyIllustration({ kind }: { kind: EmptyIllustrationKind }) {
  const id = useId().replace(/:/g, "");
  const top = `${id}-top`;
  const side = `${id}-side`;
  const tile = `${id}-tile`;
  const tileLight = `${id}-tile-light`;
  return (
    <div className="empty-artwork">
    <svg className="empty-illustration" viewBox="0 0 192 148" width="192" height="148" fill="none" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={top} x1="48" y1="18" x2="138" y2="118" gradientUnits="userSpaceOnUse">
          <stop stopColor="var(--illustration-light)" />
          <stop offset="1" stopColor="var(--illustration-mid)" />
        </linearGradient>
        <linearGradient id={side} x1="50" y1="45" x2="150" y2="132" gradientUnits="userSpaceOnUse">
          <stop stopColor="var(--illustration-mid)" />
          <stop offset="1" stopColor="var(--illustration-deep)" />
        </linearGradient>
        <radialGradient id={`${id}-glow`}><stop stopColor="var(--illustration-glow)" stopOpacity=".46" /><stop offset="1" stopColor="var(--illustration-glow)" stopOpacity="0" /></radialGradient>
        <linearGradient id={tile} x1="45" y1="10" x2="150" y2="123" gradientUnits="userSpaceOnUse">
          <stop stopColor="var(--illustration-tile-top)" />
          <stop offset="1" stopColor="var(--illustration-tile-bottom)" />
        </linearGradient>
        <radialGradient id={tileLight} cx="0" cy="0" r="1" gradientTransform="translate(101 49) rotate(90) scale(85 74)" gradientUnits="userSpaceOnUse">
          <stop stopColor="var(--illustration-tile-light)" stopOpacity=".42" />
          <stop offset="1" stopColor="var(--illustration-tile-light)" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="96" cy="123" rx="72" ry="18" fill={`url(#${id}-glow)`} />
      <rect x="40" y="8" width="112" height="112" rx="23" fill={`url(#${tile})`} stroke="var(--illustration-tile-rim)" />
      <rect x="40" y="8" width="112" height="112" rx="23" fill={`url(#${tileLight})`} />
      <g transform="translate(24 11) scale(.75)">
      <g stroke="var(--illustration-line)" strokeWidth="1.2" strokeLinejoin="round">
        {kind === "attendance" && <>
          <path d="m41 111 55-28 55 28-55 28-55-28Z" fill={`url(#${side})`} />
          <path d="M51 52h90v66H51V52Z" fill={`url(#${top})`} />
          <path d="M51 52h90v18H51V52Z" fill="var(--illustration-highlight)" />
          <path d="M66 43v18m60-18v18" strokeWidth="5" strokeLinecap="round" />
          <path d="M65 83h13m13 0h13M65 98h13m13 0h13" strokeWidth="4" strokeLinecap="round" opacity=".55" />
          <circle cx="119" cy="98" r="17" fill={`url(#${side})`} />
          <path d="m111 98 6 6 11-13" stroke="var(--illustration-highlight)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        </>}
        {kind === "sites" && <>
          <path d="M32 105 96 72l64 33-64 34-64-34Z" fill={`url(#${side})`} />
          <path d="M53 96V48l43-22v85L53 96Z" fill={`url(#${top})`} />
          <path d="m96 26 43 22v48l-43 15V26Z" fill={`url(#${side})`} />
          <path d="M53 48 96 26l43 22-43 22-43-22Z" fill="var(--illustration-highlight)" />
          <path d="m63 61 23-12v11L63 72V61Zm0 22 23-12v11L63 94V83Zm43-14 22-11v11l-22 11V69Zm0 22 22-11v10l-22 11V91Z" fill="var(--illustration-window)" />
          <path d="M91 80v34m5-44v41" strokeOpacity=".45" />
        </>}
        {kind === "work" && <>
          <path d="m30 102 66-33 66 33-66 33-66-33Z" fill={`url(#${side})`} />
          <path d="m41 95 55-27 55 27-55 28-55-28Z" fill={`url(#${top})`} />
          <path d="m52 95 44-22 44 22-44 22-44-22Z" strokeDasharray="5 4" opacity=".55" />
          <path d="M75 87V51l21-11v36L75 87Z" fill={`url(#${top})`} />
          <path d="m96 40 21 11v36L96 76V40Z" fill={`url(#${side})`} />
          <path d="M75 51 96 40l21 11-21 11-21-11Z" fill="var(--illustration-highlight)" />
          <path d="M114 86V65l17-9v22l-17 8Z" fill={`url(#${top})`} />
          <path d="m131 56 15 8v22l-15-8V56Z" fill={`url(#${side})`} />
          <path d="m114 65 17-9 15 8-17 9-15-8Z" fill="var(--illustration-highlight)" />
        </>}
        {kind === "employees" && <>
          <path d="m34 108 62-30 62 30-62 31-62-31Z" fill={`url(#${side})`} />
          <path d="M63 102c0-15 14-24 33-24s33 9 33 24v8l-33 17-33-17v-8Z" fill={`url(#${side})`} />
          <path d="M72 71c0-17 10-29 24-29s24 12 24 29v16l-24 12-24-12V71Z" fill={`url(#${top})`} />
          <path d="M68 79c0-6 13-11 28-11s28 5 28 11v8c0 6-13 11-28 11S68 93 68 87v-8Z" fill="var(--illustration-deep)" />
          <path d="M64 70c0-18 14-34 32-34s32 16 32 34c-9 9-55 9-64 0Z" fill={`url(#${top})`} />
          <path d="M61 69c0-4 16-8 35-8s35 4 35 8-16 9-35 9-35-5-35-9Z" fill="var(--illustration-highlight)" />
          <path d="M96 38v28M78 45c-8 8-10 16-10 23m46-23c8 8 10 16 10 23" opacity=".65" />
        </>}
        {kind === "materials" && <>
          <path d="m26 107 70-33 70 33-70 34-70-34Z" fill={`url(#${side})`} />
          {[0, 1, 2].map((i) => <g key={i} transform={`translate(${i * 17} ${-i * 7})`}>
            <path d="m40 91 37-18 29 15-37 18-29-15Z" fill="var(--illustration-highlight)" />
            <path d="m40 91 29 15v15L40 106V91Z" fill={`url(#${side})`} />
            <path d="m69 106 37-18v15l-37 18v-15Z" fill={`url(#${top})`} />
          </g>)}
          <path d="m54 81 39-19 12 6-39 20-12-7Zm12-8 39-19 12 6-39 20-12-7Z" fill={`url(#${top})`} />
        </>}
        {kind === "machinery" && <>
          <path d="m25 108 69-35 71 35-70 34-70-34Z" fill={`url(#${side})`} />
          <path d="M43 98V77l34-17 28 14v21L72 113 43 98Z" fill={`url(#${top})`} />
          <path d="m72 113 33-18V74L72 91v22Z" fill={`url(#${side})`} />
          <path d="m43 77 34-17 28 14-33 17-29-14Z" fill="var(--illustration-highlight)" />
          <path d="m102 76 23-11 21 10-23 12-21-11Z" fill="var(--illustration-highlight)" />
          <path d="m102 76 21 11v19l-21-11V76Zm21 11 23-12v20l-23 11V87Z" fill={`url(#${side})`} />
          <circle cx="62" cy="111" r="10" fill="var(--illustration-deep)" /><circle cx="62" cy="111" r="4" fill="var(--illustration-mid)" />
          <circle cx="123" cy="110" r="10" fill="var(--illustration-deep)" /><circle cx="123" cy="110" r="4" fill="var(--illustration-mid)" />
          <path d="M108 62V30m0 0 30-13m-30 13 31 16" strokeWidth="2" />
        </>}
        {kind === "records" && <>
          <path d="m37 106 59-31 59 31-59 31-59-31Z" fill={`url(#${side})`} />
          <path d="M58 42 99 27l38 15v70L98 129l-40-17V42Z" fill={`url(#${top})`} />
          <path d="m98 59 39-17v70l-39 17V59Z" fill={`url(#${side})`} />
          <path d="M58 42 99 27l38 15-39 17-40-17Z" fill="var(--illustration-highlight)" />
          <path d="m69 61 19 7m-19 7 19 7m-19 7 19 7m20-29 19-8m-19 23 19-8m-19 23 19-8" strokeWidth="2" opacity=".62" />
        </>}
      </g>
      </g>
    </svg>
    </div>
  );
}
