import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Button, C, Card, s } from '../components/ui';
import type { Profile } from '../lib/progress';
import { CORE_DEFAULT, CoreSettings, DAF_DEFAULT, DafSettings, getStudy, saveStudy, Study } from '../lib/study';

type Field<T> = { key: keyof T; label: string; info: string; min: number; max: number; unit?: string };

const CORE_FIELDS: Field<CoreSettings>[] = [
  { key: 'active', label: 'Words in the active set', min: 1, max: 20, info: 'How many core words you learn at the same time. A word stays in the active set until it is mastered.' },
  { key: 'cycleDays', label: 'Cycle length', unit: 'days', min: 1, max: 30, info: 'At the end of a cycle, mastered words leave the active set and only their places get new words. Unmastered words carry over.' },
  { key: 'every', label: 'Test every', unit: 'days', min: 1, max: 14, info: 'How often a core test is due. You can still practise between tests.' },
  { key: 'checkups', label: 'Mastered words re-tested per test', min: 0, max: 10, info: 'Extra questions on words you have already mastered, to make sure they stay mastered (due ones first: after 7, 14, then 30 days).' },
  { key: 'mcq', label: 'Correct multiple-choice answers before typed', min: 1, max: 10, info: 'A new word is asked as multiple choice until it has this many correct answers on different days. Then it is asked as a typed answer.' },
  { key: 'typed', label: 'Correct typed answers to master', min: 1, max: 10, info: 'Correct typed answers on different days needed to master a word. Only typed answers count toward mastery.' },
];
const DAF_FIELDS: Field<DafSettings>[] = [
  { key: 'perTest', label: 'Terms to learn per test', min: 1, max: 20, info: 'New terms and terms in progress in each test, about half and half while new terms remain.' },
  { key: 'every', label: 'Test every', unit: 'days', min: 1, max: 14, info: 'How often a daf test is due. There is no cycle: you stay on the daf until you choose another.' },
  { key: 'checkups', label: 'Mastered terms re-tested per test', min: 0, max: 10, info: 'Extra questions on terms of this daf you have already mastered, to check you still know them.' },
  { key: 'mcq', label: 'Correct multiple-choice answers before typed', min: 1, max: 10, info: 'A new term is asked as multiple choice until it has this many correct answers on different days.' },
  { key: 'typed', label: 'Correct typed answers to master', min: 1, max: 10, info: 'Correct typed answers on different days needed to master a term.' },
  { key: 'typedEssential', label: '… for Essential terms', min: 1, max: 10, info: 'Essential terms (level 1, needed to follow the sugya) need more correct typed answers.' },
];

export default function SectionSettingsScreen({ profile, section, onRules }: { profile: Profile; section: 'core' | 'daf'; onRules: () => void }) {
  const [st, setSt] = useState<Study | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    getStudy(profile.id).then(setSt);
  }, [profile.id]);
  if (!st) return null;

  const values = (section === 'core' ? st.core : st.daf) as Record<string, number>;
  const fields = (section === 'core' ? CORE_FIELDS : DAF_FIELDS) as Field<Record<string, number>>[];
  const set = (k: string, v: number) => {
    setSaved(false);
    setSt({ ...st, [section]: { ...values, [k]: v } } as Study);
  };

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      <Text style={s.h1}>{section === 'core' ? 'Core vocabulary' : 'This daf'}: settings</Text>
      <Text style={[s.muted, { marginBottom: 10 }]}>Tap ⓘ for an explanation. Changes apply from the next test.</Text>
      <Card>
        {fields.map((f) => (
          <Stepper key={String(f.key)} f={f} value={values[f.key as string]} onChange={(v) => set(f.key as string, v)} />
        ))}
      </Card>
      <Button
        title={saved ? 'Saved ✓' : 'Save'}
        onPress={async () => {
          await saveStudy(profile.id, st);
          setSaved(true);
        }}
      />
      <Button
        title="Back to the default settings"
        kind="ghost"
        onPress={() => {
          setSaved(false);
          setSt({ ...st, [section]: section === 'core' ? { ...CORE_DEFAULT } : { ...DAF_DEFAULT } } as Study);
        }}
      />
      <Button title="How it works (all the rules)" kind="secondary" onPress={onRules} />
    </ScrollView>
  );
}

function Stepper<T>({ f, value, onChange }: { f: Field<T>; value: number; onChange: (v: number) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: C.border }}>
      <View style={[s.row, { gap: 8 }]}>
        <Pressable onPress={() => setOpen(!open)} style={[s.row, { flex: 1, gap: 6 }]}>
          <Text style={[s.body, { flexShrink: 1 }]}>{f.label}</Text>
          <Text style={s.info}>ⓘ</Text>
        </Pressable>
        <Pressable onPress={() => onChange(Math.max(f.min, value - 1))} style={st.btn}><Text style={st.btnText}>−</Text></Pressable>
        <Text style={{ minWidth: 54, textAlign: 'center', fontSize: 17, fontWeight: '700', color: C.ink }}>
          {value}{f.unit ? ` ${value === 1 ? f.unit.replace(/s$/, '') : f.unit}` : ''}
        </Text>
        <Pressable onPress={() => onChange(Math.min(f.max, value + 1))} style={st.btn}><Text style={st.btnText}>+</Text></Pressable>
      </View>
      {open && <Text style={s.infoText}>{f.info}</Text>}
    </View>
  );
}

const st = {
  btn: { width: 36, height: 36, borderRadius: 18, backgroundColor: C.accentSoft, alignItems: 'center' as const, justifyContent: 'center' as const },
  btnText: { color: C.accent, fontSize: 20, fontWeight: '700' as const },
};
