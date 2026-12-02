import { toDateString } from '../logic/dateUtils';

export function makeBackupFilename(date: Date = new Date()): string {
  return `meguri-backup-${toDateString(date)}.json`;
}

export function downloadBackupJson(
  json: string,
  filename: string = makeBackupFilename(),
): void {
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export async function readBackupFile(file: File): Promise<string> {
  return file.text();
}
