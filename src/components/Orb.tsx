import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { ZodiacWheel } from './ZodiacWheel';

interface OrbProps {
  size?: number;
  spin?: boolean;
}

export const Orb = React.memo(function Orb({
  size = 112,
  spin = false,
}: OrbProps) {
  const rotation = useSharedValue(0);

  useEffect(() => {
    if (spin) {
      rotation.value = 0;
      rotation.value = withRepeat(
        withTiming(360, { duration: 14000, easing: Easing.linear }),
        -1,
        false,
      );
    } else {
      rotation.value = 0;
    }
  }, [spin, rotation]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotation.value}deg` }],
  }));

  return (
    <View style={[styles.wrap, { width: size, height: size }]}>
      {spin ? (
        <Animated.View style={[styles.inner, animStyle]}>
          <ZodiacWheel size={size} />
        </Animated.View>
      ) : (
        <ZodiacWheel size={size} />
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  inner: {
    width: '100%',
    height: '100%',
  },
});
