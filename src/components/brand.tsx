import React from 'react';
import { Image, Platform, Text, View } from 'react-native';

/** Ateret Torah branding: navy and gold, serif titles, the logo and the gold ornament line. */
export const NAVY = '#1B2A4E';
export const GOLD = '#B8862B';
export const GOLD_INK = '#8A6420';
export const SERIF = Platform.select({ web: "'Libre Baskerville', Georgia, serif", ios: 'Georgia', default: 'serif' });

export const SOURCES = ['Sefaria · Koren–Steinsaltz', 'ArtScroll Schottenstein Talmud', 'Jastrow Dictionary', 'Frank, Practical Talmud Dictionary'];

const LOGO = require('../../assets/brand/logo.png');
const RATIO = 318 / 345;

export function Logo({ width }: { width: number }) {
  return <Image source={LOGO} style={{ width, height: width * RATIO }} resizeMode="contain" accessibilityLabel="Ateret Torah logo" />;
}

/** Two gold lines with a small diamond in the middle. */
export function Ornament({ width = 70, size = 8, color = GOLD }: { width?: number; size?: number; color?: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={{ width, height: 2, backgroundColor: color }} />
      <View style={{ width: size, height: size, backgroundColor: color, transform: [{ rotate: '45deg' }] }} />
      <View style={{ width, height: 2, backgroundColor: color }} />
    </View>
  );
}

/** Home header: the logo centered above GUEMARA and the ornament. */
export function BrandHeader() {
  return (
    <View style={{ alignItems: 'center', gap: 8, paddingTop: 8, paddingBottom: 16 }}>
      <Logo width={64} />
      <Text style={{ fontFamily: SERIF, fontSize: 26, fontWeight: '700', letterSpacing: 2, color: NAVY }}>GUEMARA</Text>
      <Ornament />
    </View>
  );
}

/** Footer: Ateret Torah and the sources used. */
export function BrandFooter() {
  return (
    <View style={{ marginTop: 18, paddingTop: 16, borderTopWidth: 1, borderTopColor: '#E4DED0', alignItems: 'center', gap: 6 }}>
      <Text style={{ fontFamily: SERIF, fontSize: 14, fontWeight: '700', color: NAVY }}>Ateret Torah</Text>
      <Text style={{ fontSize: 12, lineHeight: 19, color: '#6B6F7B', textAlign: 'center' }}>Sources: {SOURCES.join(' · ')}</Text>
    </View>
  );
}
