import React, { useMemo, useState } from 'react';
import { Check, Eye, Plus, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  addCustomFieldValue,
  applyEyeTagToFieldValue,
  EMR_HISTORY_EYE_OPTIONS,
  filterFieldOptions,
  isFieldOptionSelected,
  normalizeFieldTokenKey,
  parseFieldValues,
  removeFieldValue,
  setEyeTagOnFieldItem,
  stripEyeTagFromFieldValue,
  toggleFieldValue,
  toggleFieldValueWithEye,
} from './emrStructuredFieldUtils';

interface StructuredExamFieldProps {
  label: string;
  value?: string;
  options: readonly string[];
  disabled?: boolean;
  placeholder?: string;
  searchPlaceholder?: string;
  selectionMode?: 'multiple' | 'single';
  enableEyeSelector?: boolean;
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
  enableEyeSelector = false,
  onChange,
  className = '',
}: StructuredExamFieldProps) {
  const [customDraft, setCustomDraft] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedEyeTag, setSelectedEyeTag] = useState<string>('');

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
    () =>
      enableEyeSelector
        ? parsedValues
        : parsedValues.filter((item) => !optionKeySet.has(normalizeFieldTokenKey(item))),
    [parsedValues, optionKeySet, enableEyeSelector],
  );

  const commitCustomInput = (explicitAction: boolean) => {
    const trimmed = customDraft.trim().replace(/\s+/g, ' ');
    if (!trimmed) return;
    const targetText = enableEyeSelector
      ? applyEyeTagToFieldValue(trimmed, selectedEyeTag)
      : trimmed;

    if (selectionMode === 'single') {
      if (normalizeFieldTokenKey(targetText) === normalizeFieldTokenKey(value || '')) {
        if (explicitAction) {
          toast.info('هذه المعلومة مضافة بالفعل في نفس الخانة');
        }
        setCustomDraft('');
        return;
      }
      onChange(targetText);
      setCustomDraft('');
      return;
    }

    const { nextValue, added, duplicates } = addCustomFieldValue(value, targetText);
    if (added.length > 0) {
      onChange(nextValue);
    } else if (explicitAction && duplicates.length > 0) {
      toast.info('هذه المعلومة مضافة بالفعل في نفس الخانة');
    }
    setCustomDraft('');
  };

  const handleToggleOption = (option: string) => {
    if (disabled) return;
    const formattedOption = enableEyeSelector
      ? applyEyeTagToFieldValue(option, selectedEyeTag)
      : option.trim();
    if (selectionMode === 'single') {
      const selected =
        normalizeFieldTokenKey(value || '') === normalizeFieldTokenKey(formattedOption);
      onChange(selected ? '' : formattedOption);
      return;
    }
    if (enableEyeSelector) {
      onChange(toggleFieldValueWithEye(value, option, selectedEyeTag));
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

      {/* Optional Eye Laterality Selector (for ocular surgeries, trauma, chronic eye conditions & medications) */}
      {enableEyeSelector && !disabled && (
        <div className="flex flex-wrap items-center gap-1 bg-[#F5FAFC] border border-[#DFEAF0] rounded-lg px-2 py-1">
          <span className="text-[10px] font-black text-[#718394] flex items-center gap-1 ml-1">
            <Eye size={11} className="text-[#087F8C]" /> تحديد العين:
          </span>
          {EMR_HISTORY_EYE_OPTIONS.map((eyeOpt) => {
            const active = normalizeFieldTokenKey(selectedEyeTag) === normalizeFieldTokenKey(eyeOpt.value);
            return (
              <button
                key={eyeOpt.shortLabel}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedEyeTag(eyeOpt.value)}
                className={`px-2 py-0.5 rounded-md text-[10px] font-black border transition ${
                  active
                    ? 'bg-[#087F8C] text-white border-[#087F8C]'
                    : 'bg-white text-[#172B3A] border-[#DFEAF0] hover:border-[#087F8C]'
                }`}
              >
                {eyeOpt.shortLabel}
              </button>
            );
          })}
        </div>
      )}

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
            const targetOption = enableEyeSelector
              ? applyEyeTagToFieldValue(option, selectedEyeTag)
              : option;
            const selected =
              selectionMode === 'single'
                ? normalizeFieldTokenKey(value || '') === normalizeFieldTokenKey(targetOption)
                : isFieldOptionSelected(value, targetOption) ||
                  (enableEyeSelector &&
                    parsedValues.some(
                      (pv) =>
                        normalizeFieldTokenKey(stripEyeTagFromFieldValue(pv).baseText) ===
                        normalizeFieldTokenKey(option),
                    ));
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

      {/* Inline selected/custom items stored in this same field */}
      {customOnlyValues.length > 0 && (
        <div className="flex flex-wrap gap-1 pt-0.5">
          {customOnlyValues.map((item) => {
            const { baseText, eyeTag } = stripEyeTagFromFieldValue(item);
            const showEyeControls =
              enableEyeSelector &&
              !disabled &&
              normalizeFieldTokenKey(baseText) !== normalizeFieldTokenKey('لا يوجد');
            return (
              <span
                key={item}
                className="inline-flex flex-wrap items-center gap-1 bg-[#E8F7F9] text-[#087F8C] border border-[#087F8C]/30 px-2 py-0.5 rounded-lg text-[11px] font-bold"
              >
                <span>{baseText}</span>
                {eyeTag && (
                  <span className="px-1.5 py-0.2 bg-[#087F8C] text-white rounded-md text-[10px] font-black">
                    {eyeTag}
                  </span>
                )}
                {showEyeControls && (
                  <span className="inline-flex items-center gap-0.5 mr-0.5">
                    {(['العين اليمنى (OD)', 'العين اليسرى (OS)', 'العينين (OU)'] as const).map(
                      (tagVal) => {
                        const short = tagVal.includes('(OD)') ? 'OD' : tagVal.includes('(OS)') ? 'OS' : 'OU';
                        const isCurrent = normalizeFieldTokenKey(eyeTag) === normalizeFieldTokenKey(tagVal);
                        return (
                          <button
                            key={short}
                            type="button"
                            title={`تحديد ${tagVal}`}
                            onClick={() => onChange(setEyeTagOnFieldItem(value, item, tagVal))}
                            className={`px-1 py-0.2 rounded-sm text-[9px] font-black border transition ${
                              isCurrent
                                ? 'bg-[#172B3A] text-white border-[#172B3A]'
                                : 'bg-white text-[#172B3A] border-[#DFEAF0] hover:border-[#087F8C]'
                            }`}
                          >
                            {short}
                          </button>
                        );
                      },
                    )}
                  </span>
                )}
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
            );
          })}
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

