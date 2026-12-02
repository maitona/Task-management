import { describe, expect, it } from 'vitest';
import { minutesToTimeString, stepTimeString, timeStringToMinutes } from './time';

describe('time utils', () => {
  it('converts between HH:MM and minutes', () => {
    expect(timeStringToMinutes('07:30')).toBe(450);
    expect(timeStringToMinutes('00:00')).toBe(0);
    expect(timeStringToMinutes('23:45')).toBe(1425);
    expect(minutesToTimeString(450)).toBe('07:30');
  });

  it('steps time in 15-minute and 60-minute increments with midnight wrap', () => {
    expect(stepTimeString('07:30', 15)).toBe('07:45');
    expect(stepTimeString('07:30', -15)).toBe('07:15');
    expect(stepTimeString('07:45', 15)).toBe('08:00');
    expect(stepTimeString('00:00', -15)).toBe('23:45');
    expect(stepTimeString('23:45', 15)).toBe('00:00');
    expect(stepTimeString('23:30', 60)).toBe('00:30');
    expect(stepTimeString('00:15', -60)).toBe('23:15');
  });
});
