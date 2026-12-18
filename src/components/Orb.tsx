import React, { useEffect } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

const APP_LOGO = require('../assets/app_logo.png');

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
          <Image
            source={APP_LOGO}
            style={{ width: size, height: size }}
            resizeMode="contain"
          />
        </Animated.View>
      ) : (
        <Image
          source={APP_LOGO}
          style={{ width: size, height: size }}
          resizeMode="contain"
        />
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
    alignItems: 'center',
    justifyContent: 'center',
  },
});
