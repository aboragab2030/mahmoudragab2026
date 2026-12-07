import React, { useMemo, useState } from 'react';
import { Check, Plus, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  addCustomFieldValue,
  filterFieldOptions,
  isFieldOptionSelected,
  normalizeFieldTokenKey,
  parseFieldValues,
  removeFieldValue,
  toggleFieldValue,
} from './emrStructuredFieldUtils';

interface StructuredExamFieldProps {
  label: string;
  value?: string;
  options: readonly string[];
  disabled?: boolean;
  placeholder?: string;
  searchPlaceholder?: string;
  selectionMode?: 'multiple' | 'single';
  onChange: (nextValue: string) => void;
  className?: string;
}

export function StructuredExamField({
  label,
  value,
  options,
  disabled = false,
  placeholder = 'أضف معلومة أخرى في نفس الخانة...',
  searchPlaceholder,
  selectionMode = 'multiple',
  onChange,
  className = '',
}: StructuredExamFieldProps) {
  const [customDraft, setCustomDraft] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  const parsedValues = useMemo(() => {
    if (selectionMode === 'single') {
      const trimmed = String(value || '').trim();
      return trimmed ? [trimmed] : [];
    }
    return parseFieldValues(value);
  }, [value, selectionMode]);

  const optionKeySet = useMemo(
    () => new Set(options.map((opt) => normalizeFieldTokenKey(opt))),
    [options],
  );

  const filteredOptions = useMemo(
    () => filterFieldOptions(options, searchQuery),
    [options, searchQuery],
  );

  // Any value stored in this exact field that is NOT one of the static presets
  const customOnlyValues = useMemo(
    () => parsedValues.filter((item) => !optionKeySet.has(normalizeFieldTokenKey(item))),
    [parsedValues, optionKeySet],
  );

  const commitCustomInput = (explicitAction: boolean) => {
    const trimmed = customDraft.trim().replace(/\s+/g, ' ');
    if (!trimmed) return;

    if (selectionMode === 'single') {
      if (normalizeFieldTokenKey(trimmed) === normalizeFieldTokenKey(value || '')) {
        if (explicitAction) {
          toast.info('هذه المعلومة مضافة بالفعل في نفس الخانة');
        }
        setCustomDraft('');
        return;
      }
      onChange(trimmed);
      setCustomDraft('');
      return;
    }

    const { nextValue, added, duplicates } = addCustomFieldValue(value, trimmed);
    if (added.length > 0) {
      onChange(nextValue);
    } else if (explicitAction && duplicates.length > 0) {
      toast.info('هذه المعلومة مضافة بالفعل في نفس الخانة');
    }
    setCustomDraft('');
  };

  const handleToggleOption = (option: string) => {
    if (disabled) return;
    if (selectionMode === 'single') {
      const selected =
        normalizeFieldTokenKey(value || '') === normalizeFieldTokenKey(option);
      onChange(selected ? '' : option.trim());
      return;
    }
    onChange(toggleFieldValue(value, option));
  };

  return (
    <div
      className={`bg-white border border-[#DFEAF0] rounded-xl p-2.5 space-y-2 ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-bold text-[#172B3A] block">{label}</label>
        {parsedValues.length > 0 && (
          <span className="text-[10px] font-black text-[#087F8C] bg-[#E8F7F9] px-1.5 py-0.5 rounded-md fv-num">
            {parsedValues.length}
          </span>
        )}
      </div>

      {/* Inline search inside this field's choices */}
      {!disabled && (
        <div className="relative">
          <Search
            size={12}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#718394] pointer-events-none"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={searchPlaceholder || `بحث في ${label}...`}
            aria-label={`بحث في ${label}`}
            className="w-full bg-[#F5FAFC] border border-[#DFEAF0] rounded-lg pr-7 pl-7 py-1 text-[11px] font-bold text-[#172B3A] placeholder:text-[#718394] focus:outline-hidden focus:border-[#087F8C]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label={`مسح بحث ${label}`}
              className="absolute left-2 top-1/2 -translate-y-1/2 text-[#718394] hover:text-[#172B3A]"
            >
              <X size={11} />
            </button>
          )}
        </div>
      )}

      {/* Preset options */}
      <div className="flex flex-wrap gap-1 max-h-36 overflow-y-auto">
        {filteredOptions.length === 0 ? (
          <div className="text-[11px] text-[#718394] py-0.5">
            لا توجد اختيارات مطابقة للبحث — يمكنك إضافتها من الخانة أدناه
          </div>
        ) : (
          filteredOptions.map((option) => {
            const selected =
              selectionMode === 'single'
                ? normalizeFieldTokenKey(value || '') === normalizeFieldTokenKey(option)
                : isFieldOptionSelected(value, option);
            return (
              <button
                key={option}
                type="button"
                disabled={disabled}
                aria-pressed={selected}
                onClick={() => handleToggleOption(option)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-bold transition text-right ${
                  selected
                    ? 'bg-[#087F8C] text-white border-[#087F8C]'
                    : 'bg-[#F5FAFC] text-[#172B3A] border-[#DFEAF0] hover:border-[#087F8C] hover:bg-[#E8F7F9]'
                } ${disabled ? 'opacity-65 cursor-not-allowed' : ''}`}
              >
                {selected && <Check size={11} className="shrink-0" />}
                <span>{option}</span>
              </button>
            );
          })
        )}
      </div>

      {/* Inline custom / legacy items stored in this same field */}
      {customOnlyValues.length > 0 && (
        <div className="flex flex-wrap gap-1 pt-0.5">
          {customOnlyValues.map((item) => (
            <span
              key={item}
              className="inline-flex items-center gap-1 bg-[#E8F7F9] text-[#087F8C] border border-[#087F8C]/30 px-2 py-0.5 rounded-lg text-[11px] font-bold"
            >
              <span>{item}</span>
              {!disabled && (
                <button
                  type="button"
                  aria-label={`حذف ${item}`}
                  onClick={() => {
                    if (selectionMode === 'single') {
                      onChange('');
                    } else {
                      onChange(removeFieldValue(value, item));
                    }
                  }}
                  className="text-[#087F8C] hover:text-red-600 transition"
                >
                  <X size={11} />
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      {/* Inline custom text addition within the exact same field */}
      {!disabled && (
        <div className="flex items-center gap-1.5 pt-0.5">
          <input
            type="text"
            value={customDraft}
            onChange={(e) => setCustomDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitCustomInput(true);
              }
            }}
            onBlur={() => commitCustomInput(false)}
            placeholder={placeholder}
            aria-label={`إضافة في ${label}`}
            className="flex-1 min-w-0 bg-[#F5FAFC] border border-[#DFEAF0] rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-[#172B3A] placeholder:text-[#718394] focus:outline-hidden focus:border-[#087F8C]"
          />
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => commitCustomInput(true)}
            disabled={!customDraft.trim()}
            aria-label={`إضافة إلى ${label}`}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#087F8C]/10 text-[#087F8C] hover:bg-[#087F8C] hover:text-white disabled:opacity-40 text-[11px] font-black shrink-0 transition"
          >
            <Plus size={12} />
            <span>إضافة</span>
          </button>
        </div>
      )}
    </div>
  );
}
