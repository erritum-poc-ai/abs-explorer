import { useEffect, useRef, useState } from 'react';
import { colours } from './tokens';

type YearFieldProps = {
  label: string;
  value: string;
  years: string[];
  invalid: boolean;
  hint: string;
  onChange: (text: string) => void;
  onBlur: () => void;
};

/** Editable combobox: the same field accepts a year or filters the available list. */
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
  const [active, setActive] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = `${label.toLowerCase().replace(/\s+/g, '-')}-choices`;
  const matches = years.filter((year) => year.includes(query.trim()));
  const activeYear = active >= 0 ? matches[active] : undefined;

  useEffect(() => {
    if (open && activeYear)
      document.getElementById(`${listId}-${activeYear}`)?.scrollIntoView({ block: 'nearest' });
  }, [open, activeYear, listId]);

  function selectYear(year: string) {
    onChange(year);
    setOpen(false);
    setActive(-1);
    inputRef.current?.focus();
  }

  return (
    <div
      style={{ position: 'relative' }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setOpen(false);
          setActive(-1);
          onBlur();
        }
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          border: `${invalid ? 2 : 1}px solid ${invalid ? colours.error : colours.control}`,
          borderRadius: 8,
          backgroundColor: '#fff',
        }}
      >
        <input
          ref={inputRef}
          role="combobox"
          aria-label={label}
          aria-invalid={invalid}
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && activeYear ? `${listId}-${activeYear}` : undefined}
          title={hint}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={value}
          onChange={(event) => {
            const next = event.currentTarget.value;
            setQuery(next);
            setActive(-1);
            setOpen(true);
            onChange(next);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              if (!open) {
                setQuery('');
                setOpen(true);
                setActive(-1);
              } else if (matches.length)
                setActive((current) =>
                  event.key === 'ArrowDown'
                    ? Math.min(current + 1, matches.length - 1)
                    : current <= 0
                      ? matches.length - 1
                      : current - 1,
                );
            } else if (event.key === 'Enter' && open && activeYear) {
              event.preventDefault();
              selectYear(activeYear);
            } else if (event.key === 'Escape' && open) {
              event.preventDefault();
              setOpen(false);
              setActive(-1);
            }
          }}
          style={{
            flex: 1,
            minWidth: 0,
            boxSizing: 'border-box',
            border: 0,
            borderRadius: 8,
            padding: '0 12px',
            color: '#192a2c',
            height: 46,
            fontSize: 15,
            backgroundColor: 'transparent',
          }}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label={`Choose ${label.toLowerCase()} from list`}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            setQuery('');
            setActive(-1);
            setOpen(!open);
            inputRef.current?.focus();
          }}
          style={{
            border: 0,
            background: 'transparent',
            color: '#192a2c',
            width: 42,
            height: 46,
            cursor: 'pointer',
            fontSize: 16,
          }}
        >
          ▾
        </button>
      </div>
      {open && (
        <div
          id={listId}
          role="listbox"
          aria-label={`${label} choices`}
          style={{
            position: 'absolute',
            zIndex: 100,
            top: '100%',
            left: 0,
            right: 0,
            maxHeight: 240,
            overflowY: 'auto',
            backgroundColor: '#fff',
            border: `1px solid ${colours.control}`,
            borderRadius: 8,
            boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
          }}
        >
          {matches.length ? (
            matches.map((year, index) => (
              <div
                id={`${listId}-${year}`}
                key={year}
                role="option"
                aria-selected={index === active}
                onMouseDown={(event) => event.preventDefault()}
                onMouseMove={() => setActive(index)}
                onClick={() => selectYear(year)}
                style={{
                  padding: '10px 12px',
                  minHeight: 44,
                  boxSizing: 'border-box',
                  cursor: 'pointer',
                  color: '#192a2c',
                  backgroundColor: index === active ? '#edf4ef' : '#fff',
                }}
              >
                {year}
              </div>
            ))
          ) : (
            <div style={{ padding: 12, color: '#526769' }}>No matching years.</div>
          )}
        </div>
      )}
    </div>
  );
}
