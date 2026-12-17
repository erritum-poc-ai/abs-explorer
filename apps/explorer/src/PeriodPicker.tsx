import { useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Picker } from '@react-native-picker/picker';
import {
  periodChoices,
  periodIndex,
  yearValidationError,
  type Frequency,
} from '../../../packages/core/src/domain';
import { colours as c } from './tokens';
import { YearField } from './YearField';

type Option = { value: string; label: string };

function Choice({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: Option[];
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const picker = (
    <Picker
      accessibilityLabel={label}
      selectedValue={value}
      onValueChange={(selected: string | number) => onChange(String(selected))}
      style={styles.picker}
    >
      {options.map((option) => (
        <Picker.Item key={option.value} label={option.label} value={option.value} />
      ))}
    </Picker>
  );
  return (
    <View style={styles.choice}>
      <Text style={styles.label}>{label}</Text>
      {Platform.OS === 'ios' ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${label}: ${options.find((option) => option.value === value)?.label ?? value}`}
            onPress={() => setOpen(true)}
            style={styles.iosButton}
          >
            <Text style={styles.iosButtonText}>
              {options.find((option) => option.value === value)?.label} ▾
            </Text>
          </Pressable>
          <Modal
            visible={open}
            transparent
            animationType="slide"
            onRequestClose={() => setOpen(false)}
          >
            <View style={styles.modalBackdrop}>
              <View style={styles.modalContent}>
                <Text style={styles.modalTitle}>{label}</Text>
                {picker}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setOpen(false)}
                  style={styles.done}
                >
                  <Text style={styles.doneText}>Done</Text>
                </Pressable>
              </View>
            </View>
          </Modal>
        </>
      ) : (
        <View style={styles.pickerBorder}>{picker}</View>
      )}
    </View>
  );
}

export function PeriodPicker({
  label,
  value,
  yearText,
  showYearErrors,
  first,
  last,
  frequency,
  onYearTextChange,
  onChange,
  onPeriodChange,
}: {
  label: 'From' | 'To';
  value: string;
  yearText: string;
  showYearErrors: boolean;
  first: string;
  last: string;
  frequency: Frequency;
  onYearTextChange: (value: string) => void;
  onChange: (period: string) => void;
  onPeriodChange: (period: string) => void;
}) {
  const [touched, setTouched] = useState(false);
  const choices = periodChoices(first, last, frequency);
  const years = [...new Set(choices.map((period) => period.slice(0, 4)))];
  const year = value.slice(0, 4);
  const selectedYearChoices = choices.filter((period) => period.startsWith(`${year}-`));
  const sameYear = (period: string, nextYear: string) =>
    frequency === 'annual' ? period === nextYear : period.startsWith(`${nextYear}-`);
  const part = value.slice(5);
  const labels =
    frequency === 'monthly'
      ? [
          'January',
          'February',
          'March',
          'April',
          'May',
          'June',
          'July',
          'August',
          'September',
          'October',
          'November',
          'December',
        ]
      : ['Quarter 1', 'Quarter 2', 'Quarter 3', 'Quarter 4'];
  function changeYear(nextYear: string) {
    const available = choices.filter((period) => sameYear(period, nextYear));
    const desired = frequency === 'annual' ? nextYear : `${nextYear}-${part}`;
    const desiredIndex = periodIndex(desired, frequency)!;
    const nearest = available.reduce((best, candidate) =>
      Math.abs(periodIndex(candidate, frequency)! - desiredIndex) <
      Math.abs(periodIndex(best, frequency)! - desiredIndex)
        ? candidate
        : best,
    );
    onChange(nearest);
  }
  const error = yearValidationError(yearText, first, last);
  const showError = !!error && (touched || showYearErrors);
  return (
    <View style={styles.group}>
      <View style={styles.choice}>
        <Text style={styles.label}>{label} year</Text>
        <YearField
          label={`${label} year`}
          value={yearText}
          years={years}
          invalid={showError}
          hint={`Type a four-digit year from ${first.slice(0, 4)} to ${last.slice(0, 4)}, or choose from the list.`}
          onBlur={() => setTouched(true)}
          onChange={(text) => {
            onYearTextChange(text);
            if (years.includes(text)) changeYear(text);
          }}
        />
        {showError ? (
          <Text accessibilityLiveRegion="polite" style={styles.error}>
            {error}
          </Text>
        ) : null}
      </View>
      {/* Annual periods are whole years, so the year field is the only choice. */}
      {frequency !== 'annual' && (
        <Choice
          label={`${label} ${frequency === 'monthly' ? 'month' : 'quarter'}`}
          value={part}
          options={selectedYearChoices.map((period) => {
            const suffix = period.slice(5);
            const index = frequency === 'monthly' ? Number(suffix) : Number(suffix.slice(1));
            return { value: suffix, label: labels[index - 1] };
          })}
          onChange={(nextPart) => onPeriodChange(`${year}-${nextPart}`)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, flexGrow: 1, flexBasis: 250 },
  choice: { flex: 1, minWidth: 100 },
  label: { color: c.muted, fontWeight: '700', fontSize: 12, marginBottom: 6 },
  error: { color: c.error, fontSize: 12, lineHeight: 18, marginTop: 4 },
  pickerBorder: {
    borderColor: c.control,
    borderWidth: 1,
    borderRadius: 8,
    minHeight: 48,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  picker: { color: c.ink, height: Platform.OS === 'ios' ? 210 : 48, width: '100%' },
  iosButton: {
    borderColor: c.control,
    borderWidth: 1,
    borderRadius: 8,
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  iosButtonText: { color: c.ink, fontSize: 15 },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
  modalContent: {
    backgroundColor: c.surface,
    padding: 20,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
  },
  modalTitle: { color: c.ink, fontWeight: '700', fontSize: 16 },
  done: {
    backgroundColor: c.primary,
    borderRadius: 8,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneText: { color: '#fff', fontWeight: '700' },
});
