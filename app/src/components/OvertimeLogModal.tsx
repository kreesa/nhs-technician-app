import React, { useEffect, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet, Alert, ActivityIndicator } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { addOvertimeLog } from '../services/api';
import { formatTime12h, formatDateKey, combineDateAndTime  } from '../utils/time';

type PickerField = 'date' | 'start' | 'end' | null;

interface Props {
  visible: boolean;
  jobId: string | number;
  initialDate?: Date;
  initialStart?: Date;
  initialEnd?: Date;
  onClose: () => void;
  onSuccess?: () => void;
}

const minutesOfDay = (d: Date) => d.getHours() * 60 + d.getMinutes();

export default function OvertimeLogModal({
  visible, jobId, initialDate, initialStart, initialEnd, onClose, onSuccess,
}: Props) {
  const [date, setDate] = useState(new Date());
  const [start, setStart] = useState(new Date());
  const [end, setEnd] = useState(new Date());
  const [picker, setPicker] = useState<PickerField>(null);
  const [submitting, setSubmitting] = useState(false);

  // Reset to preselected values (or "now") every time the modal opens
  useEffect(() => {
    if (!visible) return;
    const now = new Date();
    setDate(initialDate ?? now);
    setStart(initialStart ?? now);
    setEnd(initialEnd ?? now);
    setPicker(null);
  }, [visible]);

  const handleChange = (_: any, selected?: Date) => {
    const field = picker;
    setPicker(null);
    if (!selected || !field) return;

    const now = new Date();

    if (field === 'date') {
      setDate(selected);
      // if the new date is today, pull any later-than-now times back to now
      setStart((s) => (combineDateAndTime(selected, s) > now ? now : s));
      setEnd((e) => (combineDateAndTime(selected, e) > now ? now : e));
      return;
    }

    // time fields: clamp to now if the chosen time is in the future on the selected date
    const value = combineDateAndTime(date, selected) > now ? now : selected;
    if (field === 'start') setStart(value);
    else setEnd(value);
  };

  const now = new Date();
  if (combineDateAndTime(date, start) > now || combineDateAndTime(date, end) > now) {
    Alert.alert('Invalid time', 'Time cannot be in the future.');
    return;
  }

  const handleSubmit = async () => {
    if (minutesOfDay(end) <= minutesOfDay(start)) {
      Alert.alert('Invalid time', 'End time must be after start time.');
      return;
    }
    setSubmitting(true);
    try {
      await addOvertimeLog(jobId, formatDateKey(date), [
        { start_time: formatTime12h(start), end_time: formatTime12h(end) },
      ]);
      onSuccess?.();
      onClose();
    } catch (err: any) {
      Alert.alert('Error', err?.message ?? 'Failed to add time duration log.');
    } finally {
      setSubmitting(false);
    }
  };

  const Field = ({ label, value, field }: { label: string; value: string; field: PickerField }) => (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <TouchableOpacity style={styles.box} onPress={() => setPicker(field)}>
        <Text style={styles.boxText}>{value}</Text>
      </TouchableOpacity>
    </View>
  );

  const pickerValue = picker === 'date' ? date : picker === 'start' ? start : end;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.card}>
          <Text style={styles.title}>Add Time Duration Log</Text>

          <Field label="Date" value={formatDateKey(date)} field="date" />
          <Field label="Start Time" value={formatTime12h(start)} field="start" />
          <Field label="End Time" value={formatTime12h(end)} field="end" />

          {picker && (
            <DateTimePicker
              value={pickerValue}
              mode={picker === 'date' ? 'date' : 'time'}
              is24Hour={false}
              display="default"
              maximumDate={picker === 'date' ? new Date() : undefined}
              onChange={handleChange}
            />
          )}

          <View style={styles.actions}>
            <TouchableOpacity style={styles.cancelBtn} onPress={onClose} disabled={submitting}>
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.submitBtn} onPress={handleSubmit} disabled={submitting}>
              {submitting ? <ActivityIndicator color="#fff" /> : <Text style={styles.submitText}>Submit</Text>}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  card: { backgroundColor: '#fff', borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 20 },
  title: { fontSize: 18, fontWeight: '600', marginBottom: 16 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  label: { fontSize: 15, color: '#333' },
  box: { paddingVertical: 8, paddingHorizontal: 14, backgroundColor: '#f0f0f0', borderRadius: 8 },
  boxText: { fontSize: 15, fontWeight: '500' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 20, gap: 12 },
  cancelBtn: { paddingVertical: 10, paddingHorizontal: 16 },
  cancelText: { color: '#666' },
  submitBtn: { backgroundColor: '#2563eb', paddingVertical: 10, paddingHorizontal: 20, borderRadius: 8 },
  submitText: { color: '#fff', fontWeight: '600' },
});