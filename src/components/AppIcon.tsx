import React from 'react';
import { StyleProp, ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import FontAwesome6 from 'react-native-vector-icons/FontAwesome6';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { useTheme } from '../theme/ThemeContext';

export type AppIconName =
  | 'orbit'
  | 'ai-chat'
  | 'heart-handshake'
  | 'sun'
  | 'chevron-left'
  | 'chevron-right'
  | 'chevron-down'
  | 'ellipsis-vertical'
  | 'plus'
  | 'user-round'
  | 'calendar'
  | 'clock'
  | 'map-pin'
  | 'compass'
  | 'globe'
  | 'search'
  | 'pencil'
  | 'trash-2'
  | 'check'
  | 'moon'
  | 'layout-grid'
  | 'gem'
  | 'shield-check'
  | 'triangle-alert'
  | 'briefcase'
  | 'wallet'
  | 'heart'
  | 'graduation-cap'
  | 'sprout'
  | 'bell'
  | 'sunrise'
  | 'sunset'
  | 'ban'
  | 'message-square'
  | 'cpu'
  | 'arrow-right'
  | 'arrow-down'
  | 'send'
  | 'settings'
  | 'refresh-cw'
  | 'wifi'
  | 'wifi-off'
  | 'info'
  | 'download'
  | 'share'
  | 'close';

const FA6_MAP: Record<Exclude<AppIconName, 'orbit' | 'wifi-off'>, string> = {
  'ai-chat': 'comment-dots',
  'heart-handshake': 'heart',
  sun: 'sun',
  'chevron-left': 'chevron-left',
  'chevron-right': 'chevron-right',
  'chevron-down': 'chevron-down',
  'ellipsis-vertical': 'ellipsis-vertical',
  plus: 'plus',
  'user-round': 'user',
  calendar: 'calendar',
  clock: 'clock',
  'map-pin': 'location-dot',
  compass: 'compass',
  globe: 'globe',
  search: 'magnifying-glass',
  pencil: 'pencil',
  'trash-2': 'trash-can',
  check: 'check',
  moon: 'moon',
  'layout-grid': 'table-cells-large',
  gem: 'gem',
  'shield-check': 'shield-halved',
  'triangle-alert': 'triangle-exclamation',
  briefcase: 'briefcase',
  wallet: 'wallet',
  heart: 'heart',
  'graduation-cap': 'graduation-cap',
  sprout: 'seedling',
  bell: 'bell',
  sunrise: 'cloud-sun',
  sunset: 'cloud-moon',
  ban: 'ban',
  'message-square': 'message',
  cpu: 'microchip',
  'arrow-right': 'arrow-right',
  'arrow-down': 'arrow-down',
  send: 'paper-plane',
  settings: 'gear',
  'refresh-cw': 'arrows-rotate',
  wifi: 'wifi',
  info: 'circle-info',
  download: 'download',
  share: 'share-from-square',
  close: 'xmark',
};

interface AppIconProps {
  name: AppIconName;
  size?: number;
  color?: string;
  style?: StyleProp<ViewStyle>;
}

export const AppIcon = React.memo(function AppIcon({
  name,
  size = 18,
  color,
  style,
}: AppIconProps) {
  const { colors } = useTheme();
  const resolvedColor = color ?? colors.text;

  if (name === 'orbit') {
    return (
      <Svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        style={style}
      >
        <Path
          d="M3 3h18v18H3zM3 3l18 18M21 3L3 21M12 3l9 9-9 9-9-9z"
          stroke={resolvedColor}
          strokeWidth={1.8}
          strokeLinejoin="round"
        />
      </Svg>
    );
  }

  if (name === 'wifi-off') {
    return (
      <MaterialCommunityIcons
        name="wifi-off"
        size={size}
        color={resolvedColor}
        style={style}
      />
    );
  }

  return (
    <FontAwesome6
      name={FA6_MAP[name]}
      size={size}
      color={resolvedColor}
      solid
      style={style}
    />
  );
});
