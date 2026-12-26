import React, { useEffect, useRef, type ReactNode } from "react";
import {
  Animated,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { ChevronRight, type LucideIcon } from "./icons";
import * as Haptics from "expo-haptics";
import Svg, { Path, Circle } from "react-native-svg";
export const color = {
  ink: "#102F29",
  sub: "#58736C",
  green: "#067552",
  mint: "#80F4C3",
  wash: "#E2F5EB",
  bg: "#F5F7F4",
  line: "#DFE9E3",
};
export const s = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  spread: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  panel: {
    backgroundColor: "#fff",
    paddingHorizontal: 16,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: color.line,
  },
  body: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 36, gap: 16 },
  headline: {
    color: color.ink,
    fontSize: 30,
    letterSpacing: -1.2,
    fontWeight: "700",
  },
  title: {
    fontSize: 18,
    color: color.ink,
    fontWeight: "700",
    letterSpacing: -0.4,
  },
  text: { fontSize: 15, fontWeight: "600", color: color.ink },
  sub: { fontSize: 13, lineHeight: 19, color: color.sub },
  label: {
    fontWeight: "700",
    fontSize: 11,
    letterSpacing: 1.3,
    color: color.sub,
  },
  link: { color: color.green, fontWeight: "700", fontSize: 14 },
  line: { height: StyleSheet.hairlineWidth, backgroundColor: color.line },
  icon: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.wash,
    borderRadius: 15,
    width: 42,
    height: 42,
  },
  button: {
    backgroundColor: color.ink,
    padding: 16,
    borderRadius: 17,
    minHeight: 54,
    justifyContent: "center",
    alignItems: "center",
    gap: 8,
    flexDirection: "row",
  },
  hero: { padding: 22, gap: 12, borderRadius: 26, overflow: "hidden" },
});
export const tick = () => {
  void Haptics.selectionAsync().catch(() => {});
};
export function Tap({
  label,
  children,
  style,
  run,
  disabled = false,
}: {
  label: string;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  run: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      disabled={disabled}
      onPress={() => {
        tick();
        run();
      }}
      style={({ pressed }) => [
        style,
        { opacity: disabled ? 0.45 : pressed ? 0.65 : 1 },
      ]}
    >
      {children}
    </Pressable>
  );
}
export function CTA({
  label,
  run,
  light = false,
}: {
  label: string;
  run: () => void;
  light?: boolean;
}) {
  return (
    <Tap
      label={label}
      run={run}
      style={[s.button, light && { backgroundColor: color.mint }]}
    >
      <Text style={[s.text, { color: light ? color.ink : "white" }]}>
        {label}
      </Text>
      <ChevronRight color={light ? color.ink : "white"} size={18} />
    </Tap>
  );
}
export function Row({
  icon: Icon,
  title,
  hint,
  run,
  extra,
}: {
  icon: LucideIcon;
  title: string;
  hint?: string;
  run?: () => void;
  extra?: ReactNode;
}) {
  const body = (
    <View style={[s.row, { paddingVertical: 14 }]}>
      <View style={s.icon}>
        <Icon size={21} color={color.green} />
      </View>
      <View style={[s.flex, { gap: 3 }]}>
        <Text style={s.text}>{title}</Text>
        {hint && <Text style={s.sub}>{hint}</Text>}
      </View>
      {extra ?? (run ? <ChevronRight size={18} color={color.sub} /> : null)}
    </View>
  );
  return run ? (
    <Tap label={title} run={run}>
      {body}
    </Tap>
  ) : (
    body
  );
}
export function Mark({ size = 36 }: { size?: number }) {
  return (
    <Image
      source={require("../icon.png")}
      style={{ width: size, height: size, borderRadius: size * 0.27 }}
    />
  );
}
export function Card({ children }: { children: ReactNode }) {
  return (
    <LinearGradient
      colors={["#082B23", "#05523F", "#086750"]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={s.hero}
    >
      <Svg
        pointerEvents="none"
        style={{ position: "absolute", right: -94, top: -74 }}
        width={307}
        height={307}
        viewBox="0 0 300 300"
      >
        {Array.from({ length: 14 }, (_, i) => (
          <Circle
            key={i}
            cx={151 + i * 3}
            cy={147 - i * 3}
            r={55 + i * 7}
            stroke="#ABF6CB"
            strokeWidth={1}
            opacity={0.15}
            fill="none"
          />
        ))}
      </Svg>
      {children}
    </LinearGradient>
  );
}
export function Intro({ finish }: { finish: () => void }) {
  const phase = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const a = Animated.timing(phase, {
      toValue: 1,
      duration: 1250,
      useNativeDriver: true,
    });
    a.start(({ finished }) => {
      if (finished) finish();
    });
    return () => a.stop();
  }, []);
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: "#07231C",
        alignItems: "center",
        justifyContent: "center",
        gap: 20,
      }}
    >
      <Animated.View
        style={{
          opacity: phase.interpolate({
            inputRange: [0, 0.35, 1],
            outputRange: [0, 1, 1],
          }),
          transform: [
            {
              scale: phase.interpolate({
                inputRange: [0, 0.66, 1],
                outputRange: [0.55, 1.06, 1],
              }),
            },
          ],
        }}
      >
        <Svg width={90} height={48} viewBox="0 0 84 40">
          <Path d="M18 1H35L54 39H37ZM49 1H66L84 39H67Z" fill="#09bf8f" />
          <Path
            d="M0 39L18 1H35L17 39ZM31 39L49 1H66L48 39Z"
            fill={color.mint}
          />
        </Svg>
      </Animated.View>
      <Animated.Text
        style={{
          opacity: phase,
          color: "white",
          fontSize: 29,
          letterSpacing: -1,
          fontWeight: "700",
        }}
      >
        Mintshade
      </Animated.Text>
    </View>
  );
}
