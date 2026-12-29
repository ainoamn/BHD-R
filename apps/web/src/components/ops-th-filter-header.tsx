'use client';

import { useState, type ReactNode } from 'react';
import type { OpsColumnFilterKind, OpsColumnTableFilter } from '@/lib/ops-column-table';
import {
  opsColumnHasFilter,
  opsSelectValues,
  withOpsDateFilter,
  withOpsSelectFilter,
  withOpsTextFilter,
} from '@/lib/ops-column-table';

type SelectOption = { value: string; ar: string; en: string };

/**
 * Column header with ↕ sort menu + lens/calendar filter panel (shared across ops tables).
 */
export function OpsThFilterHeader({
  label,
  columnKey,
  kind,
  ar,
  filter,
  openKey,
  openId,
  extra,
  selectOptions,
  onOpenKey,
  onFilterChange,
}: {
  label: string;
  columnKey: string;
  kind: OpsColumnFilterKind;
  ar: boolean;
  filter: OpsColumnTableFilter;
  openKey: string | null;
  openId?: string;
  extra?: ReactNode;
  selectOptions?: SelectOption[];
  onOpenKey: (key: string | null) => void;
  onFilterChange: (next: OpsColumnTableFilter) => void;
}) {
  const filterable = kind !== 'none';
  const isDate = kind === 'date';
  const panelId = openId ?? columnKey;
  const filterOpen = openKey === panelId;
  const hasFilter = opsColumnHasFilter(filter, columnKey, kind);
  const sortedHere = filter.sortKey === columnKey;
  const dateRange = filter.dates[columnKey] ?? { from: '', to: '' };
  const selected = opsSelectValues(filter.select[columnKey]);
  const [optionQuery, setOptionQuery] = useState('');
  const optionNeedle = optionQuery.trim().toLocaleLowerCase();
  const visibleOptions = (selectOptions ?? []).filter((option) => {
    if (!optionNeedle) return true;
    const label = `${option.ar} ${option.en} ${option.value}`.toLocaleLowerCase();
    return label.includes(optionNeedle);
  });

  return (
    <th className={`ops-th-filter${hasFilter ? ' ops-th-filter--active' : ''}`}>
      <div className="ops-th-bar">
        <span className="ops-th-label">{label}</span>
        <span className="ops-th-tools">
          <details className="ops-th-sort" onClick={(event) => event.stopPropagation()}>
            <summary
              className={`ops-th-arrow${sortedHere ? ' is-on' : ''}`}
              aria-label={ar ? 'الفرز' : 'Sort'}
              title={ar ? 'الفرز' : 'Sort'}
              onClick={(event) => {
                const current = event.currentTarget.parentElement;
                const scope = current?.closest('thead') ?? document;
                scope.querySelectorAll('details.ops-th-sort[open]').forEach((el) => {
                  if (el !== current) el.removeAttribute('open');
                });
              }}
            >
              <span aria-hidden="true">
                {sortedHere ? (filter.sortDir === 'asc' ? '↑' : '↓') : '↕'}
              </span>
            </summary>
            <div className="ops-th-sort__menu" role="menu">
              <button
                type="button"
                role="menuitem"
                className={sortedHere && filter.sortDir === 'asc' ? 'is-on' : undefined}
                onClick={(event) => {
                  event.currentTarget.closest('details.ops-th-sort')?.removeAttribute('open');
                  onFilterChange({ ...filter, sortKey: columnKey, sortDir: 'asc' });
                }}
              >
                {ar ? 'تصاعدي ↑' : 'Ascending ↑'}
              </button>
              <button
                type="button"
                role="menuitem"
                className={sortedHere && filter.sortDir === 'desc' ? 'is-on' : undefined}
                onClick={(event) => {
                  event.currentTarget.closest('details.ops-th-sort')?.removeAttribute('open');
                  onFilterChange({ ...filter, sortKey: columnKey, sortDir: 'desc' });
                }}
              >
                {ar ? 'تنازلي ↓' : 'Descending ↓'}
              </button>
            </div>
          </details>
          {filterable ? (
            <button
              type="button"
              className={`ops-th-tool${filterOpen || hasFilter ? ' is-on' : ''}`}
              aria-expanded={filterOpen}
              aria-label={
                isDate
                  ? ar
                    ? 'تصفية بالتاريخ'
                    : 'Filter by date'
                  : ar
                    ? 'بحث في العمود'
                    : 'Search column'
              }
              title={
                isDate
                  ? ar
                    ? 'تقويم — من/إلى'
                    : 'Calendar — from/to'
                  : ar
                    ? 'عدسة البحث'
                    : 'Search'
              }
              onClick={() => onOpenKey(filterOpen ? null : panelId)}
            >
              {isDate ? '◷' : '⌕'}
            </button>
          ) : null}
        </span>
      </div>
      {extra}
      {filterable && filterOpen ? (
        <div className="ops-th-panel">
          {isDate ? (
            <div className="ops-th-dates">
              <label>
                <span>{ar ? 'من' : 'From'}</span>
                <input
                  type="date"
                  autoFocus
                  value={dateRange.from}
                  onChange={(event) =>
                    onFilterChange(
                      withOpsDateFilter(filter, columnKey, { from: event.target.value }),
                    )
                  }
                />
              </label>
              <label>
                <span>{ar ? 'إلى' : 'To'}</span>
                <input
                  type="date"
                  value={dateRange.to}
                  onChange={(event) =>
                    onFilterChange(withOpsDateFilter(filter, columnKey, { to: event.target.value }))
                  }
                />
              </label>
            </div>
          ) : kind === 'select' && selectOptions?.length ? (
            <div className="ops-th-multi" role="group" aria-label={ar ? 'تصفية العمود' : 'Filter column'}>
              <label className="ops-th-search">
                <span aria-hidden="true">⌕</span>
                <input
                  autoFocus
                  value={optionQuery}
                  onChange={(event) => setOptionQuery(event.target.value)}
                  placeholder={ar ? 'بحث…' : 'Search…'}
                />
              </label>
              <button
                type="button"
                className={selected.length === 0 ? 'is-on' : undefined}
                onClick={() => onFilterChange(withOpsSelectFilter(filter, columnKey, []))}
              >
                {ar ? 'الكل' : 'All'}
              </button>
              {visibleOptions.map((option) => {
                const checked = selected.includes(option.value);
                return (
                  <label key={option.value}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        onFilterChange(
                          withOpsSelectFilter(
                            filter,
                            columnKey,
                            checked
                              ? selected.filter((value) => value !== option.value)
                              : [...selected, option.value],
                          ),
                        )
                      }
                    />
                    {ar ? option.ar : option.en}
                  </label>
                );
              })}
              {visibleOptions.length === 0 ? <span>{ar ? 'لا نتائج' : 'No matches'}</span> : null}
            </div>
          ) : (
            <label className="ops-th-search">
              <span aria-hidden="true">⌕</span>
              <input
                autoFocus
                value={filter.text[columnKey] ?? ''}
                onChange={(event) =>
                  onFilterChange(withOpsTextFilter(filter, columnKey, event.target.value))
                }
                placeholder={ar ? 'بحث…' : 'Search…'}
              />
            </label>
          )}
        </div>
      ) : null}
    </th>
  );
}
