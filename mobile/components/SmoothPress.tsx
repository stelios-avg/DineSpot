import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

const pressSpring = { damping: 16, stiffness: 380, mass: 0.35 };
const releaseSpring = { damping: 14, stiffness: 240, mass: 0.4 };

/** A pressable that eases in and springs back, instead of snapping. */
export function SmoothPress({ style, disabled, onPressIn, onPressOut, ...rest }: PressableProps) {
  const scale = useSharedValue(1);
  const motion = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: interpolate(scale.value, [0.96, 1], [0.9, 1]),
  }));

  return (
    <AnimatedPressable
      disabled={disabled}
      onPressIn={(event) => {
        if (!disabled) scale.value = withSpring(0.96, pressSpring);
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        scale.value = withSpring(1, releaseSpring);
        onPressOut?.(event);
      }}
      style={[style as StyleProp<ViewStyle>, motion]}
      {...rest}
    />
  );
}
