import React, {useEffect, useRef} from 'react';
import {Animated, Easing, Image, StyleSheet, Text, View} from 'react-native';
import {colors} from '../theme';

export function LoadingScreen() {
  const reveal = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const animation = Animated.sequence([
      Animated.timing(reveal, {
        toValue: 1,
        duration: 450,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(reveal, {
        toValue: 0.72,
        duration: 300,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: true,
      }),
      Animated.timing(reveal, {
        toValue: 1,
        duration: 300,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [reveal]);

  const opacity = reveal.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
  });
  const scale = reveal.interpolate({
    inputRange: [0, 1],
    outputRange: [0.86, 1],
  });
  const progressScale = reveal.interpolate({
    inputRange: [0, 1],
    outputRange: [0.15, 1],
  });

  return (
    <View style={styles.container} accessibilityLabel="Loading ACHAPOT">
      <Animated.View style={{opacity, transform: [{scale}]}}>
        <Image
          source={require('../../assets/images/achapot-icon.png')}
          style={styles.logo}
          resizeMode="contain"
        />
      </Animated.View>
      <Image
        source={require('../../assets/images/achapot-noodle.png')}
        style={styles.wordmark}
        resizeMode="contain"
      />
      <Text style={styles.tagline}>Good food, right on time</Text>
      <View style={styles.track}>
        <Animated.View
          style={[styles.progress, {transform: [{scaleX: progressScale}]}]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    backgroundColor: colors.paper,
    flex: 1,
    justifyContent: 'center',
    padding: 32,
  },
  logo: {
    borderRadius: 22,
    height: 104,
    width: 104,
  },
  wordmark: {
    height: 62,
    marginTop: 18,
    width: 172,
  },
  tagline: {
    color: colors.muted,
    fontSize: 14,
    marginTop: 12,
  },
  track: {
    backgroundColor: colors.line,
    borderRadius: 999,
    height: 5,
    marginTop: 28,
    overflow: 'hidden',
    width: 150,
  },
  progress: {
    backgroundColor: colors.orange,
    borderRadius: 999,
    height: 5,
    width: '100%',
  },
});
