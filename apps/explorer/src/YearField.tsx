import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { colours as c } from './tokens';

export type YearFieldProps = {
  label: string;
  value: string;
  years: string[];
  invalid: boolean;
  hint: string;
  onChange: (text: string) => void;
  onBlur: () => void;
};

/** One editable field with a searchable list on native platforms. */
export function YearField({
  label,
  value,
  years,
  invalid,
  hint,
  onChange,
  onBlur,
}: YearFieldProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const matches = years.filter((year) => year.includes(query.trim()));
  return (
    <>
      <View style={[styles.inputContainer, invalid && styles.invalid]}>
        <TextInput
          accessibilityLabel={label}
          accessibilityHint={hint}
          aria-invalid={invalid}
          value={value}
          keyboardType="number-pad"
          onBlur={onBlur}
          onChangeText={onChange}
          style={styles.input}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Choose ${label.toLowerCase()} from list`}
          onPress={() => {
            setQuery('');
            setOpen(true);
          }}
          style={styles.toggle}
        >
          <Text style={styles.arrow}>▾</Text>
        </Pressable>
      </View>
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <Text style={styles.title}>Choose {label.toLowerCase()}</Text>
            <TextInput
              accessibilityLabel={`Filter ${label.toLowerCase()} list`}
              accessibilityHint="Type to narrow the list of years."
              value={query}
              onChangeText={setQuery}
              keyboardType="number-pad"
              placeholder="Search years"
              style={styles.search}
            />
            <ScrollView keyboardShouldPersistTaps="handled" style={styles.list}>
              {matches.length ? (
                matches.map((year) => (
                  <Pressable
                    key={year}
                    accessibilityRole="button"
                    accessibilityLabel={`Select ${year}`}
                    onPress={() => {
                      onChange(year);
                      setOpen(false);
                    }}
                    style={styles.option}
                  >
                    <Text style={styles.optionText}>{year}</Text>
                  </Pressable>
                ))
              ) : (
                <Text style={styles.noResults}>No matching years.</Text>
              )}
            </ScrollView>
            <Pressable
              accessibilityRole="button"
              onPress={() => setOpen(false)}
              style={styles.close}
            >
              <Text style={styles.closeText}>Close</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderColor: c.control,
    borderWidth: 1,
    borderRadius: 8,
    minHeight: 48,
  },
  invalid: { borderColor: c.error, borderWidth: 2 },
  input: { flex: 1, color: c.ink, fontSize: 15, paddingHorizontal: 12, minHeight: 46 },
  toggle: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  arrow: { fontSize: 18, color: c.ink },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: {
    backgroundColor: c.surface,
    padding: 20,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
  },
  title: { color: c.ink, fontWeight: '700', fontSize: 16, marginBottom: 12 },
  search: {
    borderColor: c.control,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    minHeight: 48,
    color: c.ink,
  },
  list: { maxHeight: 320 },
  option: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderColor: c.border,
  },
  optionText: { color: c.ink, fontSize: 16 },
  noResults: { color: c.muted, padding: 16 },
  close: {
    backgroundColor: c.primary,
    borderRadius: 8,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  closeText: { color: '#fff', fontWeight: '700' },
});
