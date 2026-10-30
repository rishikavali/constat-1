export type GraphicKind = "attendance" | "machinery" | "universal";

export type MotionGraphicIdentity =
  | { source: "fixed"; id: "attendance" | "machinery" }
  | { source: "variable"; id: string };

// Names are never evidence of a fixed function. Custom and variable items
// always share the neutral artwork, including names like "Machinery".
export function graphicForItem(identity: MotionGraphicIdentity): GraphicKind {
  if (identity.source === "fixed" && (identity.id === "attendance" || identity.id === "machinery"))
    return identity.id;
  return "universal";
}
