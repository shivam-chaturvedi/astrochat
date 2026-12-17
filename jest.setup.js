/* eslint-env jest */
require('react-native-gesture-handler/jestSetup');

jest.mock('react-native-reanimated', () => {
  const View = require('react-native').View;
  return {
    __esModule: true,
    default: {
      View,
      createAnimatedComponent: Comp => Comp,
    },
    View,
    useSharedValue: initial => ({ value: initial }),
    useAnimatedStyle: () => ({}),
    withTiming: val => val,
    withRepeat: val => val,
    Easing: {
      linear: jest.fn(),
      inOut: () => jest.fn(),
      ease: jest.fn(),
    },
  };
});

jest.mock('react-native-worklets', () => ({}));

jest.mock('react-native-vector-icons/FontAwesome6', () => 'FontAwesome6');
jest.mock(
  'react-native-vector-icons/MaterialCommunityIcons',
  () => 'MaterialCommunityIcons',
);

jest.mock('@react-native-community/datetimepicker', () => {
  const React = require('react');
  return {
    __esModule: true,
    default: () => React.createElement('DateTimePicker'),
    DateTimePickerAndroid: {
      open: jest.fn(),
      dismiss: jest.fn(),
    },
  };
});

jest.mock('react-native-safe-area-context', () =>
  require('react-native-safe-area-context/jest/mock').default,
);
