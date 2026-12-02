import { Text, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";
import { ui, useTheme } from "./ui";

export function Brand({ wordmarkOnly = false }: { wordmarkOnly?: boolean }) {
  const color = useTheme();
  if (wordmarkOnly) return <Text accessibilityRole="header" style={{ fontSize: 36, lineHeight: 43,
    fontWeight: "800", letterSpacing: -1, color: color.text }}>ConStat</Text>;
  return <View style={[ui.row, { gap: 7, flexShrink: 1 }]}
    accessible accessibilityLabel="ConStat · Construction Statistics">
    <Svg width={28} height={28} viewBox="0 0 32 32" aria-hidden>
      <Rect width={32} height={32} rx={7} fill={color.action} />
      {/* Same logo path as the website’s PublicBrand. */}
      <Path transform="translate(7 25) scale(1 -1)" fill={color.actionText} stroke={color.actionText} strokeWidth={0.9}
        strokeLinejoin="round" d="M9.3397-.3252Q6.7726-.3252 4.8908.7768Q3.009 1.8787 1.9897 3.9246Q.9703 5.9704.9703 8.811L.9703 8.8249Q.9703 11.6663 1.9923 13.7068Q3.0144 15.7473 4.8927 16.8436Q6.7711 17.9399 9.339 17.9399Q11.4746 17.9399 13.1431 17.1111Q14.8115 16.2823 15.8295 14.8339Q16.8474 13.3856 17.013 11.5143L17.0235 11.3934H13.4356L13.3917 11.5833Q13.1874 12.5624 12.647 13.2864Q12.1065 14.0104 11.2718 14.4127Q10.437 14.8149 9.339 14.8149Q7.9332 14.8149 6.8994 14.0892Q5.8655 13.3635 5.3008 12.0248Q4.7361 10.6861 4.7361 8.831L4.7361 8.8171Q4.7361 6.9628 5.3008 5.6101Q5.8655 4.2574 6.9046 3.5286Q7.9437 2.7998 9.3458 2.7998Q10.4078 2.7998 11.2418 3.1897Q12.0758 3.5795 12.6361 4.313Q13.1964 5.0465 13.4224 6.076L13.4468 6.1956H17.0357L17.0244 6.0658Q16.8554 4.1962 15.8343 2.7541Q14.8132 1.3121 13.1442.4934Q11.4752-.3252 9.3397-.3252Z" />
      <Path fill={color.surface} d="M24 11h9v9h-9z" />
      <Path fill={color.action} d="M24 11h3v9h-3z" />
    </Svg>
    <View style={{ flexShrink: 1 }}>
      <Text style={{ fontSize: 17, lineHeight: 19,
        fontWeight: "700", letterSpacing: -0.6, color: color.text }}>ConStat</Text>
      <Text style={{ fontSize: 7, lineHeight: 10, fontWeight: "600", letterSpacing: 0.55, color: color.muted }}>
        CONSTRUCTION STATISTICS
      </Text>
    </View>
  </View>;
}
