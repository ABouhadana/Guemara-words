import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { C, s } from './src/components/ui';
import type { Profile } from './src/lib/progress';
import ProfilesScreen from './src/screens/ProfilesScreen';
import HomeScreen, { Go } from './src/screens/HomeScreen';
import PagePickerScreen from './src/screens/PagePickerScreen';
import ReaderScreen from './src/screens/ReaderScreen';
import QuizFlow from './src/screens/QuizFlow';
import ProgressScreen from './src/screens/ProgressScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import { warmUp } from './src/lib/prepare';

type Route = 'profiles' | 'home' | Exclude<Go, 'profiles'>;

const TITLES: Record<Route, string> = {
  profiles: '',
  home: '',
  pagePicker: 'Choisir la page',
  reader: 'Page',
  quiz: 'Quiz du jour',
  progress: 'Progrès',
  settings: 'Réglages',
};

export default function App() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [route, setRoute] = useState<Route>('profiles');
  const [homeKey, setHomeKey] = useState(0);

  const goHome = () => {
    setHomeKey((k) => k + 1); // recharge les statistiques
    setRoute('home');
  };

  let screen: React.ReactNode = null;
  if (route === 'profiles' || !profile) {
    screen = <ProfilesScreen onSelect={(p) => { setProfile(p); goHome(); warmUp(p); }} />;
  } else if (route === 'home') {
    screen = <HomeScreen key={homeKey} profile={profile} go={(r) => setRoute(r === 'profiles' ? 'profiles' : r)} />;
  } else if (route === 'pagePicker') {
    screen = <PagePickerScreen profile={profile} onDone={(p) => { setProfile(p); goHome(); warmUp(p); }} />;
  } else if (route === 'reader') {
    screen = <ReaderScreen profile={profile} />;
  } else if (route === 'quiz') {
    screen = <QuizFlow profile={profile} onExit={goHome} />;
  } else if (route === 'progress') {
    screen = <ProgressScreen profile={profile} />;
  } else if (route === 'settings') {
    screen = <SettingsScreen />;
  }

  const showHeader = route !== 'profiles' && route !== 'home' && profile;

  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top', 'left', 'right']}>
        <StatusBar style="dark" />
        {showHeader && (
          <View style={[s.header, { borderBottomWidth: 1, borderBottomColor: C.border }]}>
            <Pressable onPress={goHome} hitSlop={12} style={{ padding: 8 }}>
              <Text style={{ color: C.accent, fontSize: 17 }}>‹ Accueil</Text>
            </Pressable>
            <Text style={{ flex: 1, textAlign: 'center', fontWeight: '600', fontSize: 16, color: C.ink, marginRight: 70 }}>
              {TITLES[route]}
            </Text>
          </View>
        )}
        <View style={{ flex: 1 }}>{screen}</View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
