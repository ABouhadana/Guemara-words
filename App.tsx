import React, { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { C, s } from './src/components/ui';
import type { Profile } from './src/lib/progress';
import { PREVIEW, STUDENTS, setActiveProfileName } from './src/lib/settings';
import ProfilesScreen from './src/screens/ProfilesScreen';
import HomeScreen, { Go } from './src/screens/HomeScreen';
import PagePickerScreen from './src/screens/PagePickerScreen';
import ReaderScreen from './src/screens/ReaderScreen';
import QuizFlow from './src/screens/QuizFlow';
import ProgressScreen from './src/screens/ProgressScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import SectionSettingsScreen from './src/screens/SectionSettingsScreen';
import RulesScreen from './src/screens/RulesScreen';
import MethodScreen from './src/screens/MethodScreen';
import TutorialScreen from './src/screens/TutorialScreen';
import LexHomeScreen from './src/screens/LexHomeScreen';
import LexReviewScreen from './src/screens/LexReviewScreen';
import GeneralQuestionsScreen from './src/screens/GeneralQuestionsScreen';
import ReviewCardScreen from './src/screens/ReviewCardScreen';
import StudentSamplesScreen from './src/screens/StudentSamplesScreen';
import ProposedWordsScreen from './src/screens/ProposedWordsScreen';
import OpeningScreen from './src/screens/OpeningScreen';
import { archiveDaf, warmUp } from './src/lib/prepare';
import { pageRefOf } from './src/lib/prepare';
import { loadCountedTags } from './src/lib/prepared';
import { loadReviews } from './src/lib/corrections';
import { resetAllOnce } from './src/lib/progress';

loadCountedTags();
loadReviews();

type Route = 'profiles' | 'home' | 'lexReview' | 'method' | 'tutorial' | 'general' | 'words' | 'card' | 'student' | Exclude<Go, 'profiles'>;

const TITLES: Record<Route, string> = {
  profiles: '',
  home: '',
  pagePicker: 'Choose a page',
  reader: 'Page',
  quiz: 'Daily quiz',
  quizCore: 'Core vocabulary',
  progress: 'Progress',
  settings: 'Settings',
  coreSettings: 'Core vocabulary · settings',
  dafSettings: 'This daf · settings',
  rules: 'How it works',
  verify: 'Verify',
  lexHome: '',
  lexReview: 'Verify',
  method: 'How meanings are checked',
  tutorial: 'Reviewer tutorial',
  general: '',
  words: '',
  card: '',
  student: '',
};

export default function App() {
  const [profile, setProfile] = useState<Profile | null>(PREVIEW ? { id: 'preview', name: 'Test', createdAt: '2026-12-29', page: { tractate: 'Beitzah', daf: '14a' } } : null);
  setActiveProfileName(profile?.name); // reviews are saved under this profile's name
  const [route, setRoute] = useState<Route>(PREVIEW ? 'lexHome' : 'profiles'); // the owner's test copy opens on the reviewer's first page
  const [homeKey, setHomeKey] = useState(0);
  const [fromCard, setFromCard] = useState(false); // the general questions opened from a card: back to that card
  const [opening, setOpening] = useState(!PREVIEW);
  const [single, setSingle] = useState<string | null>(null); // a word opened from the Verify search
  // new rules of 2026-12-13: everyone's learning history starts again once (profiles are kept)
  const endOpening = useCallback(() => { (STUDENTS ? resetAllOnce() : Promise.resolve()).finally(() => setOpening(false)); }, []);

  const toReview = useCallback(() => setRoute('lexHome'), []);
  const goHome = () => {
    setHomeKey((k) => k + 1); // recharge les statistiques
    setRoute(STUDENTS ? 'home' : 'lexHome');
  };

  let screen: React.ReactNode = null;
  if (opening) {
    screen = <OpeningScreen onDone={endOpening} />;
  } else if (route === 'profiles' || !profile) {
    screen = <ProfilesScreen onSelect={(p) => { setProfile(p); goHome(); if (STUDENTS) warmUp(p); }} />;
  } else if (route === 'home') {
    screen = <HomeScreen key={homeKey} profile={profile} onProfile={setProfile} go={(r) => setRoute(r === 'profiles' ? 'profiles' : r)} />;
  } else if (route === 'pagePicker') {
    screen = <PagePickerScreen profile={profile} onDone={async (p) => { await archiveDaf(profile); setProfile(p); goHome(); warmUp(p); }} />;
  } else if (route === 'reader') {
    screen = <ReaderScreen profile={profile} />;
  } else if (route === 'quiz') {
    screen = <QuizFlow key="daf" profile={profile} type="daf" onExit={goHome} />;
  } else if (route === 'quizCore') {
    screen = <QuizFlow key="core" profile={profile} type="core" onExit={goHome} />;
  } else if (route === 'progress') {
    screen = <ProgressScreen profile={profile} />;
  } else if (route === 'settings') {
    screen = <SettingsScreen />;
  } else if (route === 'coreSettings' || route === 'dafSettings') {
    screen = <SectionSettingsScreen key={route} profile={profile} section={route === 'coreSettings' ? 'core' : 'daf'} onRules={() => setRoute('rules')} />;
  } else if (route === 'rules') {
    screen = <RulesScreen profile={profile} />;
  } else if (route === 'lexHome' || route === 'verify') {
    screen = <LexHomeScreen key={homeKey} onReview={() => { setSingle(null); setRoute('lexReview'); }} onOpen={(id) => { setSingle(id); setRoute('lexReview'); }}
      onGeneral={() => setRoute('general')} onWords={() => setRoute('words')} onCard={() => setRoute('card')} onStudent={PREVIEW ? () => setRoute('student') : undefined} onSettings={STUDENTS ? undefined : () => setRoute('settings')} />;
  } else if (route === 'student') {
    screen = <StudentSamplesScreen onBack={() => setRoute('lexHome')} />;
  } else if (route === 'card') {
    screen = <ReviewCardScreen onPause={toReview} onGeneral={() => { setFromCard(true); setRoute('general'); }} />;
  } else if (route === 'general') {
    screen = <GeneralQuestionsScreen onDone={() => { setRoute(fromCard ? 'card' : 'lexHome'); setFromCard(false); }} />;
  } else if (route === 'words') {
    screen = <ProposedWordsScreen onDone={() => setRoute('lexHome')} />;
  } else if (route === 'method') {
    screen = <MethodScreen />;
  } else if (route === 'tutorial') {
    screen = <TutorialScreen onDone={() => setRoute('lexHome')} onMethod={() => setRoute('method')} />;
  } else if (route === 'lexReview') {
    screen = <LexReviewScreen key={single ?? 'list'} single={single} onPause={() => { setSingle(null); setHomeKey((k) => k + 1); setRoute('lexHome'); }} />;
  }

  const ofReview = ['method', 'tutorial', 'general', 'words'].includes(route) || (!STUDENTS && route === 'settings'); // pages opened from the reviewer's first page
  const showHeader = route !== 'profiles' && route !== 'home' && route !== 'lexReview' && route !== 'card' && route !== 'student' && profile;

  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top', 'left', 'right']}>
        <StatusBar style="dark" />
        {showHeader && (
          <View style={[s.header, { borderBottomWidth: 1, borderBottomColor: C.border }]}>
            <Pressable onPress={!STUDENTS && route === 'lexHome' ? () => setRoute('profiles') : ofReview ? () => { setRoute(fromCard ? 'card' : 'lexHome'); setFromCard(false); } : goHome} hitSlop={12} style={{ padding: 8 }}>
              <Text style={{ color: C.accent, fontSize: 17 }}>{!STUDENTS && route === 'lexHome' ? '‹ Profiles' : ofReview ? '‹ Back' : '‹ Home'}</Text>
            </Pressable>
            <Text style={{ flex: 1, textAlign: 'center', fontWeight: '600', fontSize: 16, color: C.ink, marginRight: 70 }}>
              {route === 'quiz' ? `This daf · ${pageRefOf(profile)}` : TITLES[route]}
            </Text>
          </View>
        )}
        <View style={{ flex: 1 }}>{screen}</View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
