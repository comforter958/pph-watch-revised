import type { ReviewPriority, ValidityStatus } from '../core/types';

export function formatClockTime(ts: number | null): string {
  if (!ts) return '—';
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function formatRelativeAge(ts: number, now: number): string {
  const diffSec = Math.max(0, Math.floor((now - ts) / 1000));
  if (diffSec < 5) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr}h ${diffMin % 60}m ago`;
}

export function formatPostpartumHours(deliveryTs: number, windowHours: number, now: number): string {
  const hrs = Math.max(0, Math.floor((now - deliveryTs) / 3_600_000));
  return `${hrs}h / ${windowHours}h window`;
}

export function getPriorityTextLabel(priority: ReviewPriority): string {
  switch (priority) {
    case 'RED':
      return '▲ RED · Urgent Review';
    case 'AMBER':
      return '◆ AMBER · Repeat Check';
    case 'NORMAL':
      return '● NORMAL · Within Bounds';
  }
}

export function getPriorityShortLabel(priority: ReviewPriority): string {
  switch (priority) {
    case 'RED':
      return '▲ RED';
    case 'AMBER':
      return '◆ AMBER';
    case 'NORMAL':
      return '● NORMAL';
  }
}

export function getPriorityToneClasses(priority: ReviewPriority): {
  surface: string;
  text: string;
  strongText: string;
} {
  switch (priority) {
    case 'RED':
      return {
        surface: 'bg-red-50/80 border-red-200',
        text: 'text-red-700',
        strongText: 'text-red-900',
      };
    case 'AMBER':
      return {
        surface: 'bg-amber-50/80 border-amber-200',
        text: 'text-amber-800',
        strongText: 'text-amber-950',
      };
    case 'NORMAL':
      return {
        surface: 'bg-emerald-50/50 border-emerald-200',
        text: 'text-emerald-800',
        strongText: 'text-emerald-950',
      };
  }
}

export function getValidityDisplay(status: ValidityStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'VALID':
      return { label: 'VALID', className: 'text-emerald-700 font-semibold' };
    case 'STALE':
      return { label: 'STALE', className: 'text-amber-700 font-semibold' };
    case 'MISSING':
      return { label: 'MISSING', className: 'text-red-700 font-semibold' };
    case 'INVALID':
      return { label: 'INVALID', className: 'text-purple-700 font-semibold' };
  }
}
