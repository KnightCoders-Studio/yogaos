import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function fmtDate(d: string | number | Date): string {
  return new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}
